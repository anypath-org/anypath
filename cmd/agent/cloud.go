package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"time"
)

// A queued job keeps its original source and destination across service changes.
type job struct {
	File
	src string
}
type cloudProfile struct {
	remote, auto, folder string
	managed              bool
}

var accountName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$`)

func parseProfile(line []byte) (cloudProfile, error) {
	var p *struct{ Account, Auto, Folder string }
	if err := json.Unmarshal(line, &p); err != nil {
		return cloudProfile{}, err
	}
	if p == nil {
		return cloudProfile{}, nil
	}
	if !accountName.MatchString(p.Account) || (p.Auto != "" && !valid(p.Auto)) || (p.Folder != "" && !valid(p.Folder)) {
		return cloudProfile{}, errors.New("invalid cloud profile")
	}
	return cloudProfile{p.Account + ":", p.Auto, p.Folder, true}, nil
}

func (a *Agent) configure(p cloudProfile) {
	a.Lock()
	defer a.Unlock()
	if a.cloud != nil && a.cloudProfile == p {
		return
	}
	if a.cancelScan != nil {
		a.cancelScan()
	}
	a.revision++
	a.cloudProfile = p
	a.cloud = map[string]File{}
	a.warning = ""
	if p.remote != "" {
		a.warning = "正在连接网盘…"
	}
	a.changed()
	select {
	case a.refresh <- struct{}{}:
	default:
	}
}

func (a *Agent) enqueue(f File) bool {
	if a.remote == "" {
		return false
	}
	src := a.remote
	if !strings.HasSuffix(src, ":") {
		src = strings.TrimRight(src, "/") + "/"
	}
	src += f.Path
	if a.folder != "" {
		f.Path = a.folder + "/" + f.Path
	}
	if t := a.tasks[f.Path]; t != nil && (t.Status == "等待中" || t.Status == "下载中") {
		return true
	}
	if _, err := a.root.Stat(f.Path); !os.IsNotExist(err) {
		return false
	}
	select {
	case a.queue <- job{f, src}:
		a.tasks[f.Path] = &Task{File: f, Status: "等待中"}
		a.changed()
		return true
	default:
		return false
	}
}

// A custom account must be an existing PikPak remote, never a local filesystem backend.
func listed(ctx context.Context, remote string) bool {
	out, err := exec.CommandContext(ctx, "rclone", "listremotes", "--type", "pikpak", "--exact").Output()
	if err != nil {
		return false
	}
	for _, line := range strings.Split(string(out), "\n") {
		if strings.TrimSuffix(line, "\r") == remote {
			return true
		}
	}
	return false
}
func (a *Agent) scan() {
	a.Lock()
	if a.remote == "" {
		a.Unlock()
		return
	}
	ctx, cancel := context.WithTimeout(lifetime, 3*time.Minute)
	a.cancelScan = cancel
	rev, p := a.revision, a.cloudProfile
	a.Unlock()
	defer cancel()
	if p.managed && p.remote != "pikpak:" && !listed(ctx, p.remote) {
		a.index(rev, nil, errors.New("unknown account"))
		return
	}
	cmd := exec.CommandContext(ctx, "rclone", "lsjson", "--recursive", "--files-only", "--no-modtime", "--no-mimetype", "--", p.remote)
	cmd.Stderr = os.Stderr
	out, err := cmd.Output()
	var files []File
	if err == nil {
		err = json.Unmarshal(out, &files)
	}
	a.index(rev, files, err)
}
func (a *Agent) index(rev uint64, files []File, err error) {
	a.Lock()
	defer a.Unlock()
	if rev != a.revision || a.remote == "" {
		return
	}
	defer a.changed()
	if err != nil {
		a.warning = "无法读取网盘，请检查下载设备上的 rclone 账号与版本"
		return
	}
	a.warning = ""
	a.cloud = map[string]File{}
	for _, f := range files {
		if valid(f.Path) {
			a.cloud[f.Path] = f
			if a.auto != "" && strings.HasPrefix(f.Path, a.auto+"/") {
				a.enqueue(f)
			}
		}
	}
}
