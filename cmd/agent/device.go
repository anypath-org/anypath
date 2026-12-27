package main

import (
	"anypath/internal/language"
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"anypath/internal/mesh"
	"anypath/internal/plugins"

	"golang.org/x/term"
)

// Subcommands for devices of an account (docs/decisions/0009, 0011):
//
//	anypath-agent login [-server URL] [-name NAME] [-password]
//	anypath-agent plugin install|list|update|auto|remove|exec …   (plugin.go)
//	anypath-agent run
//	anypath-agent logout
//	anypath-agent update [-channel …] | update auto [on|off]   (selfupdate.go)
//	anypath-agent version
//	anypath-agent host -root DIR   (desktop shell; JSON lines, host.go)
func subcommand(args []string) bool {
	if len(args) == 0 {
		return false
	}
	var err error
	switch args[0] {
	case "login":
		err = cmdLogin(args[1:], os.Stdin, os.Stdout)
	case "plugin":
		err = cmdPlugin(args[1:], os.Stdin, os.Stdout, os.Stderr)
	case "run":
		err = cmdRun(args[1:])
	case "logout":
		err = cmdLogout(args[1:])
	case "update":
		err = cmdUpdate(args[1:], os.Stdout)
	case "version", "-version", "--version":
		fmt.Println(version)
	case "host":
		err = cmdHost(args[1:], os.Stdin, os.Stdout)
	case "help", "-h", "--help":
		language.Fprintln(os.Stdout, usage)
	default:
		return false
	}
	var code exitCode
	if errors.As(err, &code) {
		os.Exit(int(code))
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, language.Say(err.Error()))
		if errors.Is(err, mesh.ErrRevoked) {
			os.Exit(3)
		}
		os.Exit(1)
	}
	return true
}

const officialServer = "https://space.anypath.org"

const usage = "用法：anypath-agent login [-server 空间地址] [-password] | plugin install|list|update|auto|remove|exec … | run | logout | update [-channel stable|beta] | update auto [on|off] | version"

func deviceDir(fs *flag.FlagSet) *string {
	def := os.Getenv("ANYPATH_DEVICE_DIR")
	if def == "" {
		if d, err := os.UserConfigDir(); err == nil {
			def = filepath.Join(d, "anypath", "device")
		}
	}
	return fs.String("dir", def, language.T("设备数据目录"))
}

func prompt(r *bufio.Reader, w io.Writer, label string) string {
	fmt.Fprint(w, label)
	s, _ := r.ReadString('\n')
	return strings.TrimSpace(s)
}

func cmdLogin(args []string, stdin io.Reader, stdout io.Writer) error {
	fs := flag.NewFlagSet("login", flag.ExitOnError)
	dir := deviceDir(fs)
	server := fs.String("server", officialServer, language.T("账号服务器"))
	host, _ := os.Hostname()
	name := fs.String("name", host, language.T("设备名称"))
	password := fs.Bool("password", false, language.T("在终端输入邮箱和密码登录，不用浏览器授权"))
	fs.Parse(args)
	if _, err := mesh.LoadCredential(*dir); err == nil {
		return errors.New("本设备已登录。如需更换账号，请先运行 anypath-agent logout")
	}
	base := strings.TrimSuffix(*server, "/")
	var c mesh.Credential
	var err error
	if *password {
		c, err = passwordLogin(base, *name, stdin, stdout)
	} else {
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		c, err = browserLogin(ctx, base, *name, stdout)
		stop()
	}
	if err != nil {
		return err
	}
	c.Server = base
	if err := mesh.SaveCredential(*dir, c); err != nil {
		return err
	}
	language.Fprintf(stdout, "\n已登录，设备名称「%s」。\n用 anypath-agent plugin install 安装原生插件，再运行 anypath-agent run。\n", *name)
	return nil
}

var loginClient = &http.Client{Timeout: 30 * time.Second}

func postJSON(ctx context.Context, url string, v any) (int, []byte, error) {
	body, _ := json.Marshal(v)
	req, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if language.English() {
		req.Header.Set("Accept-Language", "en") // of the letter about this device
	}
	resp, err := loginClient.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	msg, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	return resp.StatusCode, msg, nil
}

func readCredential(msg []byte) (mesh.Credential, error) {
	var c mesh.Credential
	if json.Unmarshal(msg, &c) != nil || c.ID == "" || c.Credential == "" {
		return c, errors.New("登录失败：服务器响应无效")
	}
	return c, nil
}

func passwordLogin(base, name string, stdin io.Reader, stdout io.Writer) (mesh.Credential, error) {
	in := bufio.NewReader(stdin)
	email := prompt(in, stdout, language.T("邮箱："))
	var password string
	if f, ok := stdin.(*os.File); ok && term.IsTerminal(int(f.Fd())) {
		language.Fprint(stdout, "密码：")
		b, err := term.ReadPassword(int(f.Fd()))
		fmt.Fprintln(stdout)
		if err != nil {
			return mesh.Credential{}, err
		}
		password = string(b)
	} else {
		password = prompt(in, stdout, language.T("密码："))
	}
	status, msg, err := postJSON(context.Background(), base+"/api/device/login", map[string]string{"email": email, "password": password, "name": name, "platform": systemPlatform(runtime.GOOS)})
	if err != nil {
		return mesh.Credential{}, err
	}
	if status != 201 {
		return mesh.Credential{}, fmt.Errorf("登录失败：%s", strings.TrimSpace(string(msg)))
	}
	return readCredential(msg)
}

// systemPlatform is the device platform the account server records for a
// Go GOOS; systems without their own platform stay "server".
func systemPlatform(goos string) string {
	switch goos {
	case "linux", "windows":
		return goos
	case "darwin":
		return "macos"
	}
	return "server"
}

// pollFloor is the shortest wait between polls.
var pollFloor = time.Second

// browserLogin asks the space for a grant and waits until a signed-in
// browser allows it (openspec/changes/device-authorization).
func browserLogin(ctx context.Context, base, name string, stdout io.Writer) (mesh.Credential, error) {
	var none mesh.Credential
	status, msg, err := postJSON(ctx, base+"/api/device/authorize", map[string]string{"name": name, "platform": systemPlatform(runtime.GOOS)})
	if err != nil {
		return none, err
	}
	switch status {
	case 201:
	case 404, 405:
		return none, errors.New("此空间的服务端不支持浏览器授权，请改用 anypath-agent login -password")
	default:
		return none, fmt.Errorf("登录失败：%s", strings.TrimSpace(string(msg)))
	}
	var g struct {
		Code     string `json:"code"`
		Secret   string `json:"secret"`
		Expires  int    `json:"expires_in"`
		Interval int    `json:"interval"`
	}
	if json.Unmarshal(msg, &g) != nil || g.Code == "" || g.Secret == "" {
		return none, errors.New("登录失败：服务器响应无效")
	}
	language.Fprintf(stdout, "在浏览器中打开以下链接，登录 AnyPath 账号后确认授权：\n\n  %s/device?code=%s\n\n确认码：%s（%d 分钟内有效）\n等待授权…（Ctrl-C 取消）\n", base, url.QueryEscape(g.Code), g.Code, (g.Expires+59)/60)
	wait := max(time.Duration(g.Interval)*time.Second, pollFloor)
	deadline := time.Now().Add(time.Duration(g.Expires)*time.Second + time.Minute)
	for {
		select {
		case <-ctx.Done():
			return none, errors.New("已取消登录")
		case <-time.After(wait):
		}
		if time.Now().After(deadline) {
			return none, errors.New("授权已过期，请重新运行 anypath-agent login")
		}
		status, msg, err := postJSON(ctx, base+"/api/device/poll", map[string]string{"secret": g.Secret})
		switch {
		case ctx.Err() != nil:
			return none, errors.New("已取消登录")
		case err != nil, status == 202, status >= 500:
			// Keep waiting through brief network or server trouble.
		case status == 429:
			wait += pollFloor
		case status == 201:
			return readCredential(msg)
		case status == 403:
			return none, errors.New("授权被拒绝")
		case status == 410:
			return none, errors.New("授权已过期，请重新运行 anypath-agent login")
		default:
			return none, fmt.Errorf("登录失败：%s", strings.TrimSpace(string(msg)))
		}
	}
}

func cmdRun(args []string) error {
	fs := flag.NewFlagSet("run", flag.ExitOnError)
	dir := deviceDir(fs)
	fs.Parse(args)
	c, err := mesh.LoadCredential(*dir)
	if err != nil {
		return errors.New("本设备尚未登录，请先运行 anypath-agent login")
	}
	logf := func(f string, a ...any) { fmt.Fprintln(os.Stderr, language.T(f, a...)) }
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	h := &plugins.Host{Root: pluginRoot(*dir), Client: pluginClient, Logf: logf}
	defer h.Close()
	cfg := mesh.Config{Server: c.Server, Dir: *dir, Proxy: os.Getenv("ANYPATH_SERVER_PROXY"), Platform: systemPlatform(runtime.GOOS), Logf: logf}
	// Services are published only in spaces that declare a device network.
	publish, known := spaceMesh(ctx, c.Server)
	if publish || !known {
		cfg.Services = h
	} else {
		logf("此空间未启用设备组网，原生插件照常运行，不发布服务")
	}
	n, err := mesh.New(cfg)
	if err != nil {
		return err
	}
	// Programs call other devices through this device's proxy.
	h.Peers = func() (string, string, error) {
		if cfg.Services == nil {
			return "", "", errors.New("此空间未启用设备组网")
		}
		st := n.Status()
		return st.Proxy, st.Token, nil
	}
	go watchInstalled(ctx, *dir, c.Server, h, logf)
	go autoUpdates(ctx, *dir, logf)
	// A new device program stops everything here and takes this process.
	runCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	restart := make(chan string, 1)
	go selfUpdates(runCtx, *dir, logf, restart)
	var next string
	go func() {
		select {
		case next = <-restart:
			cancel()
		case <-runCtx.Done():
		}
	}()
	list, _ := loadInstalled(*dir)
	logf("设备 %s 已启动，原生插件 %d 个，设备程序 %s", c.ID, len(list), version)
	err = n.Run(runCtx)
	if next != "" {
		h.Close()
		stop()
		err := restartInto(next)
		// Exec failed: exit so that the service manager starts the new program.
		return fmt.Errorf("无法以新设备程序重启：%w", err)
	}
	if errors.Is(err, context.Canceled) {
		return nil
	}
	return err
}

// watchInstalled runs the installed plugins and follows changes made by
// anypath-agent plugin while running.
func watchInstalled(ctx context.Context, dir, space string, h *plugins.Host, logf func(string, ...any)) {
	file := filepath.Join(pluginRoot(dir), "installed.json")
	// Contents, not modification times: two writes within one tick of the
	// file system clock keep the same time.
	var seen []byte
	first := true
	for {
		b, _ := os.ReadFile(file)
		if first || !bytes.Equal(b, seen) {
			first, seen = false, b
			list, err := loadInstalled(dir)
			if err != nil {
				logf("%v", err)
			} else {
				h.Switch(space, list, filepath.Join(dir, "shares.json"))
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(watchEvery):
		}
	}
}

var watchEvery = 5 * time.Second

// spaceMesh reads whether the space declares a device network.
func spaceMesh(ctx context.Context, server string) (publish, known bool) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", server+"/workspace/info", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return false, false
	}
	defer resp.Body.Close()
	var info struct {
		Mesh bool `json:"mesh"`
	}
	if resp.StatusCode != 200 || json.NewDecoder(io.LimitReader(resp.Body, 1<<16)).Decode(&info) != nil {
		return false, false
	}
	return info.Mesh, true
}

func cmdLogout(args []string) error {
	fs := flag.NewFlagSet("logout", flag.ExitOnError)
	dir := deviceDir(fs)
	fs.Parse(args)
	c, err := mesh.LoadCredential(*dir)
	if err != nil {
		return errors.New("本设备尚未登录")
	}
	req, _ := http.NewRequest("DELETE", c.Server+"/api/devices/"+c.ID, nil)
	req.Header.Set("Authorization", "Bearer "+c.Credential)
	if resp, err := (&http.Client{Timeout: 15 * time.Second}).Do(req); err == nil {
		resp.Body.Close()
	} else {
		language.Fprintln(os.Stderr, "无法通知服务器，请在其他设备的「我的设备」中移除本设备")
	}
	if err := mesh.Forget(*dir); err != nil {
		return err
	}
	language.Fprintln(os.Stdout, "已退出，原生插件及其数据保留")
	return nil
}
