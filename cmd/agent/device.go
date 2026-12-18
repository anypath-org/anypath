package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"anypath/internal/mesh"
	"anypath/internal/plugins"

	"golang.org/x/term"
)

// Subcommands for devices of an account (docs/decisions/0009, 0011):
//
//	anypath-agent login [-server URL] [-name NAME]
//	anypath-agent plugin install|list|remove|exec …   (plugin.go)
//	anypath-agent run
//	anypath-agent logout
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
	case "host":
		err = cmdHost(args[1:], os.Stdin, os.Stdout)
	case "help", "-h", "--help":
		fmt.Println(usage)
	default:
		return false
	}
	var code exitCode
	if errors.As(err, &code) {
		os.Exit(int(code))
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		if errors.Is(err, mesh.ErrRevoked) {
			os.Exit(3)
		}
		os.Exit(1)
	}
	return true
}

const officialServer = "https://space.anypath.org"

const usage = "用法：anypath-agent login [-server 空间地址] | plugin install|list|remove|exec … | run | logout"

func deviceDir(fs *flag.FlagSet) *string {
	def := os.Getenv("ANYPATH_DEVICE_DIR")
	if def == "" {
		if d, err := os.UserConfigDir(); err == nil {
			def = filepath.Join(d, "anypath", "device")
		}
	}
	return fs.String("dir", def, "设备数据目录")
}

func prompt(r *bufio.Reader, w io.Writer, label string) string {
	fmt.Fprint(w, label)
	s, _ := r.ReadString('\n')
	return strings.TrimSpace(s)
}

func cmdLogin(args []string, stdin io.Reader, stdout io.Writer) error {
	fs := flag.NewFlagSet("login", flag.ExitOnError)
	dir := deviceDir(fs)
	server := fs.String("server", officialServer, "账号服务器")
	host, _ := os.Hostname()
	name := fs.String("name", host, "设备名称")
	fs.Parse(args)
	if _, err := mesh.LoadCredential(*dir); err == nil {
		return errors.New("本设备已登录。如需更换账号，请先运行 anypath-agent logout")
	}
	in := bufio.NewReader(stdin)
	email := prompt(in, stdout, "邮箱：")
	var password string
	if f, ok := stdin.(*os.File); ok && term.IsTerminal(int(f.Fd())) {
		fmt.Fprint(stdout, "密码：")
		b, err := term.ReadPassword(int(f.Fd()))
		fmt.Fprintln(stdout)
		if err != nil {
			return err
		}
		password = string(b)
	} else {
		password = prompt(in, stdout, "密码：")
	}
	body, _ := json.Marshal(map[string]string{"email": email, "password": password, "name": *name, "platform": "server"})
	resp, err := (&http.Client{Timeout: 30 * time.Second}).Post(strings.TrimSuffix(*server, "/")+"/api/device/login", "application/json", bytes.NewReader(body))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	msg, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if resp.StatusCode != 201 {
		return fmt.Errorf("登录失败：%s", strings.TrimSpace(string(msg)))
	}
	var c mesh.Credential
	if json.Unmarshal(msg, &c) != nil {
		return errors.New("登录失败：服务器响应无效")
	}
	c.Server = strings.TrimSuffix(*server, "/")
	if err := mesh.SaveCredential(*dir, c); err != nil {
		return err
	}
	fmt.Fprintf(stdout, "\n已登录，设备名称「%s」。\n用 anypath-agent plugin install 安装原生插件，再运行 anypath-agent run。\n", *name)
	return nil
}

func cmdRun(args []string) error {
	fs := flag.NewFlagSet("run", flag.ExitOnError)
	dir := deviceDir(fs)
	fs.Parse(args)
	c, err := mesh.LoadCredential(*dir)
	if err != nil {
		return errors.New("本设备尚未登录，请先运行 anypath-agent login")
	}
	logf := func(f string, a ...any) { fmt.Fprintf(os.Stderr, f+"\n", a...) }
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	h := &plugins.Host{Root: pluginRoot(*dir), Client: pluginClient, Logf: logf}
	defer h.Close()
	cfg := mesh.Config{Server: c.Server, Dir: *dir, Proxy: os.Getenv("ANYPATH_SERVER_PROXY"), Logf: logf}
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
	list, _ := loadInstalled(*dir)
	logf("设备 %s 已启动，原生插件 %d 个", c.ID, len(list))
	err = n.Run(ctx)
	if errors.Is(err, context.Canceled) {
		return nil
	}
	return err
}

// watchInstalled runs the installed plugins and follows changes made by
// anypath-agent plugin while running.
func watchInstalled(ctx context.Context, dir, space string, h *plugins.Host, logf func(string, ...any)) {
	file := filepath.Join(pluginRoot(dir), "installed.json")
	var seen time.Time
	first := true
	for {
		fi, err := os.Stat(file)
		var mod time.Time
		if err == nil {
			mod = fi.ModTime()
		}
		if first || !mod.Equal(seen) {
			first, seen = false, mod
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
		fmt.Fprintln(os.Stderr, "无法通知服务器，请在其他设备的「我的设备」中移除本设备")
	}
	if err := mesh.Forget(*dir); err != nil {
		return err
	}
	fmt.Println("已退出，原生插件及其数据保留")
	return nil
}
