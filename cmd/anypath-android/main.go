// Command anypath-android is built with -buildmode=c-shared into
// libanypathnode.so for the Android client, which loads it at runtime and
// calls the exported functions in export.go (docs/decisions/0009). Every
// call takes and returns JSON; the Android client stops the node when the
// app goes to the background.
package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"

	"anypath/internal/mesh"
)

func main() {}

var (
	mu      sync.Mutex
	session *mesh.Session
)

func reply(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func errorReply(err error) string { return reply(mesh.Report{Error: err.Error()}) }

// start replaces any running node. Input is mesh.Start, output the first report.
func start(config string) string {
	var cfg mesh.Start
	if err := json.Unmarshal([]byte(config), &cfg); err != nil {
		return reply(mesh.Report{Error: "invalid start config"})
	}
	mu.Lock()
	defer mu.Unlock()
	if session != nil {
		session.Close()
		session = nil
	}
	if err := workDirs(cfg.Dir); err != nil {
		return errorReply(err)
	}
	s, first, err := mesh.Open(cfg, nil)
	if err != nil {
		return errorReply(err)
	}
	session = s
	return reply(first)
}

// status returns the latest report, or null when no node runs.
func status() string {
	mu.Lock()
	defer mu.Unlock()
	if session == nil {
		return "null"
	}
	select {
	case <-session.Done():
		last := session.Last()
		if !last.Revoked {
			session = nil
			return "null"
		}
		return reply(last)
	default:
		return reply(session.Last())
	}
}

func stop() {
	mu.Lock()
	defer mu.Unlock()
	if session != nil {
		session.Close()
		session = nil
	}
}

// workDirs points the network library at directories inside the device
// directory. An Android app has no home or cache directory in its
// environment, its working directory is / and the default temporary
// directory is not writable; without TS_LOGS_DIR the library panics when
// the device network starts.
func workDirs(dir string) error {
	if !filepath.IsAbs(dir) {
		return nil // rejected by mesh.Open
	}
	for name, sub := range map[string]string{"TS_LOGS_DIR": "tailnet-logs", "TMPDIR": "tmp"} {
		if d := os.Getenv(name); d != "" {
			if fi, err := os.Stat(d); err == nil && fi.IsDir() {
				continue
			}
		}
		d := filepath.Join(dir, sub)
		if err := os.MkdirAll(d, 0700); err != nil {
			return errors.New("无法创建设备目录")
		}
		os.Setenv(name, d)
	}
	return nil
}
