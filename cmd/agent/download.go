package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

// The download service of an account device: the same rclone-backed
// interface as a paired download device, offered as the device service
// "cloud" while cloud.json in the device directory names a remote.
const cloudFile = "cloud.json"

type cloudService struct {
	agent *Agent
	file  string
	mu    sync.Mutex
	raw   string // cloud.json as last applied
	ready bool   // rclone is installed
	emit  func(string)
}

// life ends running rclone commands when the device stops.
func newCloudService(life context.Context, dir, downloads string) (*cloudService, error) {
	if downloads == "" {
		downloads = filepath.Join(dir, "downloads")
	}
	if !filepath.IsAbs(downloads) {
		return nil, errors.New("invalid download directory")
	}
	a, err := newAgent(downloads)
	if err != nil {
		return nil, err
	}
	a.life = life
	c := &cloudService{agent: a, file: filepath.Join(dir, cloudFile)}
	a.onChange = func() { c.send("state") }
	a.configure(cloudProfile{})
	c.reload()
	a.start()
	return c, nil
}

// bind sets where "info" and "state" lines go once the device exists.
func (c *cloudService) bind(emit func(string)) {
	c.mu.Lock()
	c.emit = emit
	c.mu.Unlock()
}

func (c *cloudService) send(line string) {
	c.mu.Lock()
	emit := c.emit
	c.mu.Unlock()
	if emit != nil {
		emit(line)
	}
}

// reload applies cloud.json if it changed. A missing or invalid file
// switches the service off, and a device without rclone does not offer it.
func (c *cloudService) reload() {
	b, _ := os.ReadFile(c.file)
	_, err := exec.LookPath("rclone")
	c.mu.Lock()
	same := string(b) == c.raw
	found := (err == nil) != c.ready
	c.raw, c.ready = string(b), err == nil
	c.mu.Unlock()
	if !same {
		var p cloudProfile
		if len(b) > 0 {
			p, _ = parseProfile(b)
		}
		c.agent.configure(p)
	} else if found && err == nil {
		// rclone was just installed: list the cloud now.
		select {
		case c.agent.refresh <- struct{}{}:
		default:
		}
	}
	if !same || found {
		c.send("info")
	}
}

// problem says why configured downloads are not offered, or "".
func (c *cloudService) problem() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.raw != "" && !c.ready {
		return "这台设备未安装 rclone，安装并配置网盘远端后才能作为下载设备"
	}
	return ""
}

// watch picks up changes made by `anypath-agent download` while running.
func (c *cloudService) watch(done <-chan struct{}) {
	tick := time.NewTicker(3 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-done:
			return
		case <-tick.C:
			c.reload()
		}
	}
}

// set stores the settings (nil or JSON null: off) and applies them.
func (c *cloudService) set(raw json.RawMessage) error {
	if err := saveCloud(c.file, raw); err != nil {
		return err
	}
	c.reload()
	return nil
}

func saveCloud(file string, raw json.RawMessage) error {
	var p cloudProfile
	if len(raw) > 0 {
		var err error
		if p, err = parseProfile(raw); err != nil {
			return errors.New("网盘设置无效")
		}
	}
	if p.remote == "" {
		if err := os.Remove(file); err != nil && !os.IsNotExist(err) {
			return err
		}
		return nil
	}
	tmp := file + ".tmp"
	if err := os.WriteFile(tmp, raw, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, file)
}

// current returns the applied settings, nil when off.
func (c *cloudService) current() json.RawMessage {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.raw == "" {
		return nil
	}
	if _, err := parseProfile([]byte(c.raw)); err != nil {
		return nil
	}
	return json.RawMessage(c.raw)
}

func (c *cloudService) offered() []string {
	c.agent.Lock()
	defer c.agent.Unlock()
	c.mu.Lock()
	ready := c.ready
	c.mu.Unlock()
	if c.agent.remote == "" || !ready {
		return nil
	}
	return []string{"cloud"}
}

func (c *cloudService) handler() http.Handler {
	name, _ := os.Hostname()
	m := c.agent.mux(name)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if c.offered() == nil {
			http.Error(w, "下载服务未开启", 404)
			return
		}
		m.ServeHTTP(w, r)
	})
}

func (c *cloudService) services() map[string]http.Handler {
	return map[string]http.Handler{"cloud": c.handler()}
}

// Graphical sessions on macOS and Linux often lack the directories where
// rclone is installed.
func extendPath() {
	if runtime.GOOS == "windows" {
		return
	}
	path := os.Getenv("PATH")
	for _, dir := range []string{"/opt/homebrew/bin", "/usr/local/bin"} {
		if !strings.Contains(":"+path+":", ":"+dir+":") {
			path += ":" + dir
		}
	}
	os.Setenv("PATH", strings.TrimPrefix(path, ":"))
}

// anypath-agent download enable [-remote NAME] [-auto DIR] [-folder DIR] | disable | status
func cmdDownload(args []string) error {
	usage := errors.New("用法：anypath-agent download enable [-remote 名称] [-auto 目录] [-folder 目录] | disable | status")
	if len(args) == 0 {
		return usage
	}
	fs := flag.NewFlagSet("download", flag.ExitOnError)
	dir := deviceDir(fs)
	remote := fs.String("remote", "pikpak", "rclone 中的 PikPak 远端名称")
	auto := fs.String("auto", "", "自动下载的网盘目录")
	folder := fs.String("folder", "", "下载目录下的保存位置")
	fs.Parse(args[1:])
	file := filepath.Join(*dir, cloudFile)
	switch args[0] {
	case "enable":
		raw, _ := json.Marshal(map[string]string{"account": strings.TrimSuffix(*remote, ":"), "auto": strings.Trim(*auto, "/"), "folder": strings.Trim(*folder, "/")})
		if err := os.MkdirAll(*dir, 0700); err != nil {
			return err
		}
		if err := saveCloud(file, raw); err != nil {
			return err
		}
		fmt.Printf("已开启下载服务，文件保存在 %s。正在运行的设备几秒内生效\n", filepath.Join(*dir, "downloads"))
	case "disable":
		if err := saveCloud(file, nil); err != nil {
			return err
		}
		fmt.Println("已停用下载服务，已下载的文件保留")
	case "status":
		b, _ := os.ReadFile(file)
		p, err := parseProfile(b)
		if len(b) == 0 || err != nil || p.remote == "" {
			fmt.Println("下载服务未开启")
			return nil
		}
		fmt.Printf("下载服务已开启\n远端\t%s\n自动下载\t%s\n保存位置\t%s\n", p.remote, p.auto, filepath.Join(*dir, "downloads", filepath.FromSlash(p.folder)))
	default:
		return usage
	}
	return nil
}
