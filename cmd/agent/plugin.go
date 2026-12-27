package main

import (
	"anypath/internal/language"
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"anypath/internal/mesh"
	"anypath/internal/plugins"
)

// Native plugins on a headless device (openspec file-plugins):
//
//	anypath-agent plugin install [-y] 标识|签名包文件
//	anypath-agent plugin list
//	anypath-agent plugin update [-y] [标识…]
//	anypath-agent plugin auto [on|off]
//	anypath-agent plugin remove [-purge] 标识
//	anypath-agent plugin network 标识 follow|direct|http://主机:端口
//	anypath-agent plugin exec 标识 [参数…]
//
// Installed packages are kept in <dir>/plugins/installed.json; programs and
// private data under <dir>/plugins as on desktops.

var (
	registryURL  = "https://plugins.anypath.org/registry-v1.json"
	pluginClient = &http.Client{Timeout: 10 * time.Minute}
)

const pluginUsage = "用法：anypath-agent plugin install [-y] 标识|签名包文件 | list | update [-y] [标识…] | auto [on|off] | remove [-purge] 标识 | network 标识 follow|direct|http://主机:端口 | exec 标识 [参数…]"

func pluginRoot(dir string) string { return filepath.Join(dir, "plugins") }

func loadInstalled(dir string) ([]plugins.Installed, error) {
	b, err := os.ReadFile(filepath.Join(pluginRoot(dir), "installed.json"))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var list []plugins.Installed
	if err := json.Unmarshal(b, &list); err != nil {
		return nil, errors.New("已安装插件列表损坏")
	}
	return list, nil
}

func saveInstalled(dir string, list []plugins.Installed) error {
	root := pluginRoot(dir)
	if err := os.MkdirAll(root, 0700); err != nil {
		return err
	}
	b, _ := json.MarshalIndent(list, "", " ")
	tmp := filepath.Join(root, "installed.json.tmp")
	if err := os.WriteFile(tmp, b, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(root, "installed.json"))
}

// offer is a native plugin in the market. The market is not signed: what it
// tells only decides which package to look at (openspec plugin-index).
type offer struct {
	Manifest    plugins.Manifest
	Fingerprint string
	pkg         *plugins.Verified // of entries that contain the package

	address string
	size    int64
	sha256  string
}

// load returns the verified package, which has to be the plugin, version and
// publisher the market listed.
func (o *offer) load(ctx context.Context) (*plugins.Verified, error) {
	if o.pkg != nil {
		return o.pkg, nil
	}
	req, err := http.NewRequestWithContext(ctx, "GET", o.address, nil)
	if err != nil {
		return nil, err
	}
	resp, err := pluginClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("无法下载插件包：%w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("无法下载插件包：HTTP %d", resp.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, o.size+1))
	if err != nil {
		return nil, fmt.Errorf("无法下载插件包：%w", err)
	}
	sum := sha256.Sum256(b)
	var p plugins.Package
	if int64(len(b)) != o.size || hex.EncodeToString(sum[:]) != o.sha256 || json.Unmarshal(b, &p) != nil {
		return nil, errors.New("插件包与市场目录不符")
	}
	v, err := plugins.Verify(p)
	if err != nil {
		return nil, err
	}
	if v.Fingerprint != o.Fingerprint || v.Manifest.ID != o.Manifest.ID || v.Manifest.Version != o.Manifest.Version {
		return nil, errors.New("插件包与市场目录不符")
	}
	return v, nil
}

// readOffer reads a market entry: a signed package, or a manifest without
// its page and the address of the package.
func readOffer(raw json.RawMessage) *offer {
	var e struct {
		plugins.Package
		Manifest    *plugins.Manifest `json:"manifest"`
		Fingerprint string            `json:"fingerprint"`
		URL         string            `json:"url"`
		Size        int64             `json:"size"`
		SHA256      string            `json:"sha256"`
	}
	if json.Unmarshal(raw, &e) != nil {
		return nil
	}
	if e.Manifest == nil {
		v, err := plugins.Verify(e.Package)
		if err != nil {
			return nil
		}
		return &offer{Manifest: v.Manifest, Fingerprint: v.Fingerprint, pkg: v}
	}
	base, err := url.Parse(registryURL)
	if err != nil {
		return nil
	}
	at, err := base.Parse(e.URL)
	if err != nil || at.Scheme != base.Scheme || at.Host == "" || e.Size <= 0 || e.Size > 3_000_000 ||
		e.Manifest.View != "native" || !plugins.ValidVersion(e.Manifest.Version) || !plugins.Trusted(e.Fingerprint) {
		return nil
	}
	return &offer{Manifest: *e.Manifest, Fingerprint: e.Fingerprint, address: at.String(), size: e.Size, sha256: e.SHA256}
}

// marketOffers reads the official market and keeps the native plugins.
func marketOffers(ctx context.Context) ([]*offer, error) {
	req, _ := http.NewRequestWithContext(ctx, "GET", registryURL, nil)
	resp, err := pluginClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("无法读取插件市场：%w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("无法读取插件市场：HTTP %d", resp.StatusCode)
	}
	var list []json.RawMessage
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&list); err != nil {
		return nil, errors.New("插件市场内容无效")
	}
	var out []*offer
	for _, raw := range list {
		if o := readOffer(raw); o != nil {
			out = append(out, o)
		}
	}
	return out, nil
}

// newest picks the highest version of id; fingerprint, when set, keeps
// to one publisher.
func newest(all []*offer, id, fingerprint string) *offer {
	var best *offer
	for _, v := range all {
		if v.Manifest.ID != id || (fingerprint != "" && v.Fingerprint != fingerprint) {
			continue
		}
		if best == nil || plugins.Compare(v.Manifest.Version, best.Manifest.Version) > 0 {
			best = v
		}
	}
	return best
}

// fromMarket returns the newest native package with id in the official
// market that this device can run.
func fromMarket(ctx context.Context, id string) (*plugins.Verified, error) {
	all, err := marketOffers(ctx)
	if err != nil {
		return nil, err
	}
	best := newest(all, id, "")
	if best == nil {
		return nil, errors.New("插件市场中没有这个原生插件：" + id)
	}
	return best.load(ctx)
}

// replacing checks that v can join list and returns the plugins of the
// same publisher it replaces.
func replacing(list []plugins.Installed, v *plugins.Verified) (map[string]string, error) {
	replaced := map[string]string{}
	for _, item := range list {
		other, err := plugins.Verify(item.Package)
		if err == nil && other.Fingerprint == v.Fingerprint && slices.Contains(v.Manifest.Replaces, other.Manifest.ID) {
			replaced[other.Manifest.ID] = title(other.Manifest)
		}
	}
	for _, item := range list {
		other, err := plugins.Verify(item.Package)
		if err != nil || other.Manifest.ID == v.Manifest.ID || replaced[other.Manifest.ID] != "" {
			continue
		}
		for _, s := range v.Manifest.Services {
			if slices.Contains(other.Manifest.Services, s) {
				return nil, fmt.Errorf("服务名冲突：%s 已由 %s 提供", s, title(other.Manifest))
			}
		}
	}
	return replaced, nil
}

// place fetches and stores v in place of its older version and of the
// plugins it replaces, and returns the new list.
func place(ctx context.Context, dir string, list []plugins.Installed, v *plugins.Verified, replaced map[string]string) ([]plugins.Installed, error) {
	root := pluginRoot(dir)
	if _, err := plugins.Fetch(ctx, pluginClient, root, v); err != nil {
		return list, err
	}
	list = slices.Clone(list)
	item := plugins.Installed{Package: v.Package, Enabled: true}
	at := slices.IndexFunc(list, func(i plugins.Installed) bool {
		other, err := plugins.Verify(i.Package)
		return err == nil && other.Manifest.ID == v.Manifest.ID
	})
	if at >= 0 {
		item.Network, item.Enabled = list[at].Network, list[at].Enabled
		list[at] = item
	} else {
		list = append(list, item)
	}
	list = slices.DeleteFunc(list, func(i plugins.Installed) bool {
		other, err := plugins.Verify(i.Package)
		return err == nil && replaced[other.Manifest.ID] != ""
	})
	if err := saveInstalled(dir, list); err != nil {
		return list, err
	}
	for id := range replaced {
		os.RemoveAll(filepath.Join(root, "programs", id))
	}
	// Older programs of this plugin are no longer needed.
	programs := filepath.Join(root, "programs", v.Manifest.ID)
	if entries, err := os.ReadDir(programs); err == nil {
		for _, e := range entries {
			if e.Name() != v.Manifest.Version {
				os.RemoveAll(filepath.Join(programs, e.Name()))
			}
		}
	}
	return list, nil
}

// changes lists what a new version asks for beyond the installed one; such
// updates need confirmation, as on desktops.
func changes(old, next *plugins.Manifest) []string {
	var out []string
	if next.Name != old.Name {
		out = append(out, "名称改为「"+next.Name+"」")
	}
	if next.View != old.View {
		out = append(out, "视图改为 "+next.View)
	}
	for _, p := range next.Permissions {
		if !slices.Contains(old.Permissions, p) {
			out = append(out, "新增权限 "+p)
		}
	}
	if next.Network && !old.Network {
		out = append(out, "需要联网")
	}
	for _, s := range next.Services {
		if !slices.Contains(old.Services, s) {
			out = append(out, "新增服务 "+s)
		}
	}
	return out
}

func title(m plugins.Manifest) string { return m.Title(language.English()) }

// listed joins the changes for display.
func listed(changes []string) string {
	if !language.English() {
		return strings.Join(changes, "，")
	}
	out := make([]string, len(changes))
	for i, c := range changes {
		out[i] = language.Say(c)
	}
	return strings.Join(out, ", ")
}

// updatePlugins brings installed plugins (or only the given ones) to the
// newest version of the same publisher in the market. confirm decides
// updates that ask for more; quiet leaves out plugins that are current.
func updatePlugins(ctx context.Context, dir string, only []string, confirm func(*plugins.Verified, []string) bool, say func(string, ...any), quiet bool) error {
	list, err := loadInstalled(dir)
	if err != nil {
		return err
	}
	var current []*plugins.Verified
	for _, item := range list {
		if v, err := plugins.Verify(item.Package); err == nil && (len(only) == 0 || slices.Contains(only, v.Manifest.ID)) {
			current = append(current, v)
		}
	}
	for _, id := range only {
		if !slices.ContainsFunc(current, func(v *plugins.Verified) bool { return v.Manifest.ID == id }) {
			return errors.New("没有安装这个插件：" + id)
		}
	}
	if len(current) == 0 {
		if !quiet {
			say("尚未安装原生插件")
		}
		return nil
	}
	all, err := marketOffers(ctx)
	if err != nil {
		return err
	}
	for _, old := range current {
		name := title(old.Manifest)
		if newest(all, old.Manifest.ID, old.Fingerprint) == nil {
			if !quiet {
				say("%s %s：插件市场中没有，跳过", name, old.Manifest.Version)
			}
			continue
		}
		var found *offer
		for _, v := range all {
			if v.Manifest.ID != old.Manifest.ID || v.Fingerprint != old.Fingerprint || plugins.Compare(v.Manifest.Version, old.Manifest.Version) <= 0 {
				continue
			}
			if _, ok := v.Manifest.Program(); !ok {
				continue
			}
			if found == nil || plugins.Compare(v.Manifest.Version, found.Manifest.Version) > 0 {
				found = v
			}
		}
		if found == nil {
			if !quiet {
				say("%s %s：已是最新", name, old.Manifest.Version)
			}
			continue
		}
		best, err := found.load(ctx)
		if err != nil {
			say("%s：更新到 %s 失败：%v", name, found.Manifest.Version, err)
			continue
		}
		if c := changes(&old.Manifest, &best.Manifest); len(c) > 0 && !confirm(best, c) {
			say("%s %s：新版本 %s 需要确认（%s），未更新", name, old.Manifest.Version, best.Manifest.Version, listed(c))
			continue
		}
		replaced, err := replacing(list, best)
		if err == nil {
			list, err = place(ctx, dir, list, best, replaced)
		}
		if err != nil {
			say("%s：更新到 %s 失败：%v", name, best.Manifest.Version, err)
			continue
		}
		say("已更新 %s %s → %s", name, old.Manifest.Version, best.Manifest.Version)
	}
	return nil
}

// Settings of the plugins on this device.
type pluginSettings struct {
	AutoUpdate bool `json:"autoUpdate"`
}

func loadSettings(dir string) pluginSettings {
	var s pluginSettings
	b, err := os.ReadFile(filepath.Join(pluginRoot(dir), "settings.json"))
	if err == nil {
		json.Unmarshal(b, &s)
	}
	return s
}

func saveSettings(dir string, s pluginSettings) error {
	root := pluginRoot(dir)
	if err := os.MkdirAll(root, 0700); err != nil {
		return err
	}
	b, _ := json.Marshal(s)
	tmp := filepath.Join(root, "settings.json.tmp")
	if err := os.WriteFile(tmp, b, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(root, "settings.json"))
}

func autoText(on bool) string {
	if on {
		return "开启"
	}
	return "关闭"
}

// When anypath-agent run checks for updates, if switched on.
var (
	autoFirst = time.Minute
	autoEvery = 6 * time.Hour
)

func autoUpdates(ctx context.Context, dir string, logf func(string, ...any)) {
	wait := autoFirst
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = autoEvery
		updateRound(ctx, dir, logf)
	}
}

// updateRound applies the updates that need no confirmation.
func updateRound(ctx context.Context, dir string, logf func(string, ...any)) {
	if !loadSettings(dir).AutoUpdate {
		return
	}
	never := func(*plugins.Verified, []string) bool { return false }
	// Stopping, e.g. to restart into a new device program, is no error.
	if err := updatePlugins(ctx, dir, nil, never, logf, true); err != nil && ctx.Err() == nil {
		logf("插件自动更新：%v", err)
	}
}

func fromFile(path string) (*plugins.Verified, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var p plugins.Package
	if err := json.Unmarshal(b, &p); err != nil {
		return nil, errors.New("签名包格式无效")
	}
	return plugins.Verify(p)
}

func loggedIn(dir string) (mesh.Credential, error) {
	c, err := mesh.LoadCredential(dir)
	if err != nil {
		return c, errors.New("本设备尚未登录，请先运行 anypath-agent login")
	}
	return c, nil
}

func cmdPlugin(args []string, stdin io.Reader, stdout, stderr io.Writer) error {
	if len(args) == 0 {
		return errors.New(pluginUsage)
	}
	fs := flag.NewFlagSet("plugin "+args[0], flag.ContinueOnError)
	fs.SetOutput(stderr)
	dir := deviceDir(fs)
	yes := fs.Bool("y", false, language.T("不再确认"))
	purge := fs.Bool("purge", false, language.T("同时删除插件数据"))
	if args[0] == "exec" {
		// Everything after the plugin ID belongs to the plugin.
		if err := fs.Parse(nil); err != nil {
			return err
		}
	} else if err := fs.Parse(args[1:]); err != nil {
		return err
	}
	c, err := loggedIn(*dir)
	if err != nil {
		return err
	}
	list, err := loadInstalled(*dir)
	if err != nil {
		return err
	}
	host := &plugins.Host{Root: pluginRoot(*dir), Client: pluginClient}
	find := func(id string) (int, *plugins.Verified) {
		for i, item := range list {
			if v, err := plugins.Verify(item.Package); err == nil && v.Manifest.ID == id {
				return i, v
			}
		}
		return -1, nil
	}
	switch rest := fs.Args(); {
	case args[0] == "list" && len(rest) == 0:
		if len(list) == 0 {
			language.Fprintln(stdout, "尚未安装原生插件")
		}
		for _, item := range list {
			v, err := plugins.Verify(item.Package)
			if err != nil {
				language.Fprintf(stdout, "（无效）\t%v\n", err)
				continue
			}
			fmt.Fprintf(stdout, "%s\t%s\t%s\t%s", v.Manifest.ID, v.Manifest.Version, title(v.Manifest), strings.Join(v.Manifest.Services, ","))
			if item.Network != "" {
				fmt.Fprintf(stdout, "\t%s", language.Say(networkText(item.Network)))
			}
			fmt.Fprintln(stdout)
		}
		language.Fprintf(stdout, "自动更新：%s（anypath-agent plugin auto on|off）\n", autoText(loadSettings(*dir).AutoUpdate))
		return nil
	case args[0] == "update":
		in := bufio.NewReader(stdin)
		confirm := func(v *plugins.Verified, c []string) bool {
			if *yes {
				return true
			}
			language.Fprintf(stdout, "「%s」%s：%s。更新？[y/N] ", title(v.Manifest), v.Manifest.Version, listed(c))
			answer, _ := in.ReadString('\n')
			a := strings.ToLower(strings.TrimSpace(answer))
			return a == "y" || a == "yes"
		}
		say := func(f string, a ...any) { fmt.Fprintln(stdout, language.T(f, a...)) }
		if err := updatePlugins(context.Background(), *dir, rest, confirm, say, false); err != nil {
			return err
		}
		language.Fprintln(stdout, "运行中的 anypath-agent run 会自动改用新版本。")
		return nil
	case args[0] == "auto" && len(rest) <= 1:
		st := loadSettings(*dir)
		if len(rest) == 0 {
			language.Fprintf(stdout, "自动更新：%s\n", autoText(st.AutoUpdate))
			return nil
		}
		switch rest[0] {
		case "on":
			st.AutoUpdate = true
		case "off":
			st.AutoUpdate = false
		default:
			return errors.New(pluginUsage)
		}
		if err := saveSettings(*dir, st); err != nil {
			return err
		}
		if st.AutoUpdate {
			language.Fprintln(stdout, "已开启自动更新：anypath-agent run 启动 1 分钟后检查一次，之后每 6 小时检查；需要确认的更新只记入日志，用 anypath-agent plugin update 处理。")
		} else {
			language.Fprintln(stdout, "已关闭自动更新")
		}
		return nil
	case args[0] == "install" && len(rest) == 1:
		ctx := context.Background()
		var v *plugins.Verified
		if _, statErr := os.Stat(rest[0]); statErr == nil {
			v, err = fromFile(rest[0])
		} else {
			v, err = fromMarket(ctx, rest[0])
		}
		if err != nil {
			return err
		}
		if _, ok := v.Manifest.Program(); !ok {
			return errors.New("此插件不支持本机平台")
		}
		_, old := find(v.Manifest.ID)
		if old != nil && plugins.Compare(v.Manifest.Version, old.Manifest.Version) <= 0 {
			return fmt.Errorf("已安装 %s %s", title(old.Manifest), old.Manifest.Version)
		}
		// Plugins of the same publisher that this one replaces leave the
		// list; their data directory is taken over when it starts.
		replaced, err := replacing(list, v)
		if err != nil {
			return err
		}
		language.Fprintf(stdout, "原生插件「%s」%s 可以读写本机用户可访问的全部文件。\n", title(v.Manifest), v.Manifest.Version)
		if !*yes {
			language.Fprint(stdout, "继续安装？[y/N] ")
			answer, _ := bufio.NewReader(stdin).ReadString('\n')
			if a := strings.ToLower(strings.TrimSpace(answer)); a != "y" && a != "yes" {
				return errors.New("已取消")
			}
		}
		if _, err := place(ctx, *dir, list, v, replaced); err != nil {
			return err
		}
		for _, name := range replaced {
			language.Fprintf(stdout, "已取代 %s，其数据由新插件接管。\n", name)
		}
		language.Fprintf(stdout, "已安装 %s %s。运行中的 anypath-agent run 会自动启动它。\n", title(v.Manifest), v.Manifest.Version)
		return nil
	case args[0] == "remove" && len(rest) == 1:
		at, v := find(rest[0])
		if v == nil {
			return errors.New("没有安装这个插件")
		}
		list = slices.Delete(list, at, at+1)
		if err := saveInstalled(*dir, list); err != nil {
			return err
		}
		os.RemoveAll(filepath.Join(host.Root, "programs", v.Manifest.ID))
		if *purge {
			os.RemoveAll(host.DataDir(c.Server, v.Manifest.ID))
			language.Fprintln(stdout, "已移除插件及其数据")
		} else {
			language.Fprintln(stdout, "已移除插件，数据保留；加 -purge 可一并删除")
		}
		return nil
	case args[0] == "network" && len(rest) == 2:
		at, v := find(rest[0])
		if v == nil {
			return errors.New("没有安装这个插件")
		}
		if !v.Manifest.Network {
			return fmt.Errorf("「%s」不访问互联网，无需设置代理", title(v.Manifest))
		}
		network := ""
		switch rest[1] {
		case "follow":
		case plugins.Direct:
			network = plugins.Direct
		default:
			if network, err = plugins.ParseProxy(rest[1]); err != nil {
				return err
			}
		}
		list[at].Network = network
		if err := saveInstalled(*dir, list); err != nil {
			return err
		}
		language.Fprintf(stdout, "「%s」：%s。运行中的 anypath-agent run 会自动重启它。\n", title(v.Manifest), networkText(network))
		return nil
	case args[0] == "exec" && len(args) >= 2:
		at, v := find(args[1])
		if v == nil {
			return errors.New("没有安装这个插件")
		}
		host.Legacy = filepath.Join(*dir, "shares.json")
		cmd, err := host.Command(context.Background(), c.Server, v, list[at].Network, args[2:])
		if err != nil {
			return err
		}
		cmd.Stdin, cmd.Stdout, cmd.Stderr = stdin, stdout, stderr
		err = cmd.Run()
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			return exitCode(exit.ExitCode())
		}
		return err
	}
	return errors.New(pluginUsage)
}

func networkText(network string) string {
	switch network {
	case "":
		return "跟随设备程序"
	case plugins.Direct:
		return "直连"
	}
	return "走代理 " + network
}

// exitCode passes a plugin command's exit status through.
type exitCode int

func (e exitCode) Error() string { return fmt.Sprintf("插件命令退出码 %d", int(e)) }
