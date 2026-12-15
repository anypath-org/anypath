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
	"sync"
	"syscall"
	"time"

	"anypath/internal/mesh"

	"golang.org/x/term"
)

// Subcommands for devices of an official account (docs/decisions/0009):
//
//	anypath-agent login [-server URL] [-name NAME]
//	anypath-agent share list | add NAME PATH | remove NAME
//	anypath-agent download enable [-remote NAME] [-auto DIR] [-folder DIR] | disable | status
//	anypath-agent run
//	anypath-agent logout
//	anypath-agent node   (desktop shell; JSON lines on stdin/stdout)
func subcommand(args []string) bool {
	if len(args) == 0 {
		return false
	}
	var err error
	extendPath()
	switch args[0] {
	case "login":
		err = cmdLogin(args[1:], os.Stdin, os.Stdout)
	case "share":
		err = cmdShare(args[1:])
	case "download":
		err = cmdDownload(args[1:])
	case "run":
		err = cmdRun(args[1:])
	case "logout":
		err = cmdLogout(args[1:])
	case "node":
		err = cmdNode(os.Stdin, os.Stdout)
	case "help", "-h", "--help":
		fmt.Println("用法：anypath-agent login | share list|add 名称 路径|remove 名称 | download enable|disable|status | run | logout")
	default:
		return false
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
	fmt.Fprintf(stdout, "\n已登录，设备名称「%s」。账号邮箱会收到新设备提醒。\n用 anypath-agent share add 名称 路径 共享目录，再运行 anypath-agent run。\n", *name)
	return nil
}

func cmdShare(args []string) error {
	fs := flag.NewFlagSet("share", flag.ExitOnError)
	dir := deviceDir(fs)
	fs.Parse(args)
	store := mesh.NewShares(filepath.Join(*dir, "shares.json"))
	list := store.List()
	rest := fs.Args()
	if len(rest) == 0 || rest[0] == "list" {
		if len(list) == 0 {
			fmt.Println("尚未共享任何目录")
		}
		for _, s := range list {
			fmt.Printf("%s\t%s\n", s.Name, s.Path)
		}
		return nil
	}
	switch {
	case rest[0] == "add" && len(rest) == 3:
		path, err := filepath.Abs(rest[2])
		if err != nil {
			return err
		}
		for _, s := range list {
			if s.Name == rest[1] {
				return errors.New("共享名称重复")
			}
		}
		list = append(list, mesh.Share{Name: rest[1], Path: path})
	case rest[0] == "remove" && len(rest) == 2:
		out := list[:0]
		for _, s := range list {
			if s.Name != rest[1] {
				out = append(out, s)
			}
		}
		if len(out) == len(list) {
			return errors.New("没有这个共享")
		}
		list = out
	default:
		return errors.New("用法：anypath-agent share list | add 名称 路径 | remove 名称")
	}
	if err := store.Save(list); err != nil {
		return err
	}
	fmt.Println("已保存，正在运行的设备会立即生效")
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
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	cloud, err := newCloudService(ctx, *dir, os.Getenv("DOWNLOAD_DIR"))
	if err != nil {
		return err
	}
	n, err := mesh.New(mesh.Config{Server: c.Server, Dir: *dir, Proxy: os.Getenv("ANYPATH_SERVER_PROXY"), Services: cloud.services(), Offered: cloud.offered,
		Logf: func(f string, a ...any) { fmt.Fprintf(os.Stderr, f+"\n", a...) }})
	if err != nil {
		return err
	}
	cloud.bind(n.Emit)
	go cloud.watch(ctx.Done())
	state := "未开启"
	if cloud.offered() != nil {
		state = "已开启"
	}
	fmt.Fprintf(os.Stderr, "设备 %s 已启动，共享 %d 个目录，下载服务%s\n", c.ID, len(n.Shares().List()), state)
	if p := cloud.problem(); p != "" {
		fmt.Fprintln(os.Stderr, p)
	}
	err = n.Run(ctx)
	if errors.Is(err, context.Canceled) {
		return nil
	}
	return err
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
	fmt.Println("已退出，共享目录设置保留")
	return nil
}

// cmdNode serves the desktop shell. The first stdin line is a JSON object
// {"server": "...", "dir": "...", "credential": {...}|null}; a credential
// replaces the stored one; "downloads" is the download directory. Later
// lines are {"shares": [...]} or {"cloud": {...}|null} (download service
// settings, null: off). stdout carries {"status": ...} lines, {"error": ...}
// replies and {"revoked": true}; every line names the download settings in
// effect. The node exits when stdin closes (the shell quit).
func cmdNode(stdin io.Reader, stdout io.Writer) error {
	in := bufio.NewScanner(stdin)
	in.Buffer(make([]byte, 64<<10), 64<<10)
	var mu sync.Mutex
	enc := json.NewEncoder(stdout)
	var cloud *cloudService
	out := func(r mesh.Report) {
		mu.Lock()
		line := struct {
			mesh.Report
			Cloud        json.RawMessage `json:"cloud,omitempty"`
			CloudProblem string          `json:"cloudProblem,omitempty"`
		}{Report: r}
		if cloud != nil {
			line.Cloud, line.CloudProblem = cloud.current(), cloud.problem()
		}
		enc.Encode(line)
		mu.Unlock()
	}
	if !in.Scan() {
		return errors.New("missing start line")
	}
	var start mesh.Start
	if err := json.Unmarshal(in.Bytes(), &start); err != nil {
		return errors.New("invalid start line")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	service, err := newCloudService(ctx, start.Dir, start.Downloads)
	if err != nil {
		out(mesh.Report{Error: err.Error()})
		return err
	}
	mu.Lock()
	cloud = service
	mu.Unlock()
	start.Services, start.Offered = cloud.services(), cloud.offered
	s, first, err := mesh.Open(start, out)
	if err != nil {
		out(mesh.Report{Error: err.Error()})
		return err
	}
	defer s.Close()
	cloud.bind(s.Emit)
	go cloud.watch(ctx.Done())
	out(first)
	lines := make(chan []byte)
	go func() {
		for in.Scan() {
			lines <- append([]byte(nil), in.Bytes()...)
		}
		close(lines)
	}()
	for {
		select {
		case line, ok := <-lines:
			if !ok {
				return nil
			}
			var cmd struct {
				Shares *[]mesh.Share   `json:"shares"`
				Cloud  json.RawMessage `json:"cloud"`
			}
			if json.Unmarshal(line, &cmd) != nil || (cmd.Shares == nil) == (cmd.Cloud == nil) {
				out(mesh.Report{Error: "invalid command"})
				continue
			}
			if cmd.Cloud != nil {
				if err := cloud.set(cmd.Cloud); err != nil {
					out(mesh.Report{Error: err.Error()})
					continue
				}
				out(s.Last())
				continue
			}
			r, err := s.SetShares(*cmd.Shares)
			if err != nil {
				out(mesh.Report{Error: err.Error()})
				continue
			}
			out(r)
		case <-s.Done():
			if s.Last().Revoked {
				return mesh.ErrRevoked
			}
			return nil
		}
	}
}
