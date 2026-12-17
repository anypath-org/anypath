package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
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

const pluginUsage = "用法：anypath-agent plugin install [-y] 标识|签名包文件 | list | remove [-purge] 标识 | network 标识 follow|direct|http://主机:端口 | exec 标识 [参数…]"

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

// fromMarket returns the newest native package with id in the official
// market that this device can run.
func fromMarket(ctx context.Context, id string) (*plugins.Verified, error) {
	req, _ := http.NewRequestWithContext(ctx, "GET", registryURL, nil)
	resp, err := pluginClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("无法读取插件市场：%w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("无法读取插件市场：HTTP %d", resp.StatusCode)
	}
	var list []plugins.Package
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&list); err != nil {
		return nil, errors.New("插件市场内容无效")
	}
	var best *plugins.Verified
	for _, p := range list {
		v, err := plugins.Verify(p)
		if err != nil || v.Manifest.ID != id {
			continue
		}
		if best == nil || plugins.Compare(v.Manifest.Version, best.Manifest.Version) > 0 {
			best = v
		}
	}
	if best == nil {
		return nil, errors.New("插件市场中没有这个原生插件：" + id)
	}
	return best, nil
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
	yes := fs.Bool("y", false, "不再确认")
	purge := fs.Bool("purge", false, "同时删除插件数据")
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
			fmt.Fprintln(stdout, "尚未安装原生插件")
		}
		for _, item := range list {
			v, err := plugins.Verify(item.Package)
			if err != nil {
				fmt.Fprintf(stdout, "（无效）\t%v\n", err)
				continue
			}
			fmt.Fprintf(stdout, "%s\t%s\t%s\t%s", v.Manifest.ID, v.Manifest.Version, v.Manifest.Name, strings.Join(v.Manifest.Services, ","))
			if item.Network != "" {
				fmt.Fprintf(stdout, "\t%s", networkText(item.Network))
			}
			fmt.Fprintln(stdout)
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
		at, old := find(v.Manifest.ID)
		if old != nil && plugins.Compare(v.Manifest.Version, old.Manifest.Version) <= 0 {
			return fmt.Errorf("已安装 %s %s", old.Manifest.Name, old.Manifest.Version)
		}
		// Plugins of the same publisher that this one replaces leave the
		// list; their data directory is taken over when it starts.
		replaced := map[string]string{}
		for _, item := range list {
			other, err := plugins.Verify(item.Package)
			if err == nil && other.Fingerprint == v.Fingerprint && slices.Contains(v.Manifest.Replaces, other.Manifest.ID) {
				replaced[other.Manifest.ID] = other.Manifest.Name
			}
		}
		for _, item := range list {
			other, err := plugins.Verify(item.Package)
			if err != nil || other.Manifest.ID == v.Manifest.ID || replaced[other.Manifest.ID] != "" {
				continue
			}
			for _, s := range v.Manifest.Services {
				if slices.Contains(other.Manifest.Services, s) {
					return fmt.Errorf("服务名冲突：%s 已由 %s 提供", s, other.Manifest.Name)
				}
			}
		}
		fmt.Fprintf(stdout, "原生插件「%s」%s 可以读写本机用户可访问的全部文件。\n", v.Manifest.Name, v.Manifest.Version)
		if !*yes {
			fmt.Fprint(stdout, "继续安装？[y/N] ")
			answer, _ := bufio.NewReader(stdin).ReadString('\n')
			if a := strings.ToLower(strings.TrimSpace(answer)); a != "y" && a != "yes" {
				return errors.New("已取消")
			}
		}
		if _, err := plugins.Fetch(ctx, pluginClient, host.Root, v); err != nil {
			return err
		}
		item := plugins.Installed{Package: v.Package, Enabled: true}
		if at >= 0 {
			item.Network = list[at].Network
			list[at] = item
		} else {
			list = append(list, item)
		}
		list = slices.DeleteFunc(list, func(i plugins.Installed) bool {
			other, err := plugins.Verify(i.Package)
			return err == nil && replaced[other.Manifest.ID] != ""
		})
		if err := saveInstalled(*dir, list); err != nil {
			return err
		}
		for id, name := range replaced {
			os.RemoveAll(filepath.Join(host.Root, "programs", id))
			fmt.Fprintf(stdout, "已取代 %s，其数据由新插件接管。\n", name)
		}
		fmt.Fprintf(stdout, "已安装 %s %s。运行中的 anypath-agent run 会自动启动它。\n", v.Manifest.Name, v.Manifest.Version)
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
			fmt.Fprintln(stdout, "已移除插件及其数据")
		} else {
			fmt.Fprintln(stdout, "已移除插件，数据保留；加 -purge 可一并删除")
		}
		return nil
	case args[0] == "network" && len(rest) == 2:
		at, v := find(rest[0])
		if v == nil {
			return errors.New("没有安装这个插件")
		}
		if !v.Manifest.Network {
			return fmt.Errorf("「%s」不访问互联网，无需设置代理", v.Manifest.Name)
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
		fmt.Fprintf(stdout, "「%s」：%s。运行中的 anypath-agent run 会自动重启它。\n", v.Manifest.Name, networkText(network))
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
