package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

func fakeRclone(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX rclone fixture")
	}
	dir := t.TempDir()
	err := os.WriteFile(filepath.Join(dir, "rclone"), []byte(`#!/bin/sh
case "$1" in
 listremotes) echo family: ;;
 lsjson) echo '[{"Path":"inbox/demo","Size":4}]' ;;
 cat) test "$5" = "family:inbox/demo" || exit 1; printf demo ;;
 *) exit 1 ;;
esac
`), 0700)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir)
}

func TestCloudService(t *testing.T) {
	fakeRclone(t)
	bin := os.Getenv("PATH")
	dir := t.TempDir()
	t.Setenv("ANYPATH_DEVICE_DIR", dir)
	c, err := newCloudService(t.Context(), dir, "")
	if err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	lines := map[string]int{}
	c.bind(func(line string) { mu.Lock(); lines[line]++; mu.Unlock() })
	seen := func(line string) int { mu.Lock(); defer mu.Unlock(); return lines[line] }
	h := c.handler()
	call := func(method, target string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, target, nil))
		return w
	}
	wait := func(what string, ok func() bool) {
		t.Helper()
		for deadline := time.Now().Add(10 * time.Second); !ok(); time.Sleep(20 * time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatal("timed out: " + what)
			}
		}
	}
	if c.offered() != nil || call("GET", "/api/state").Code != 404 || c.current() != nil {
		t.Fatal("service on before it was enabled")
	}
	if err := c.set(json.RawMessage(`{"account":"../x"}`)); err == nil {
		t.Fatal("invalid settings accepted")
	}
	if err := c.set(json.RawMessage(`{"account":"family","auto":"","folder":"saved"}`)); err != nil {
		t.Fatal(err)
	}
	if got := c.offered(); len(got) != 1 || got[0] != "cloud" || seen("info") != 1 || c.current() == nil {
		t.Fatalf("offered %v info %d", got, seen("info"))
	}
	if info, err := os.Stat(filepath.Join(dir, cloudFile)); err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("cloud.json %v %v", info, err)
	}
	wait("cloud listing", func() bool { return strings.Contains(call("GET", "/api/state").Body.String(), `"inbox/demo"`) })
	if w := call("POST", "/api/download?path=missing"); w.Code != 409 {
		t.Fatalf("missing file: %d", w.Code)
	}
	if w := call("POST", "/api/download?path=inbox/demo"); w.Code != 200 {
		t.Fatalf("download: %d %s", w.Code, w.Body)
	}
	wait("download", func() bool {
		b, _ := os.ReadFile(filepath.Join(dir, "downloads", "saved", "inbox", "demo"))
		return string(b) == "demo"
	})
	if w := call("GET", "/api/file?path=saved/inbox/demo"); w.Code != 200 || w.Body.String() != "demo" {
		t.Fatalf("file: %d", w.Code)
	}
	if seen("state") == 0 {
		t.Fatal("no state line")
	}
	// Without rclone the device does not offer downloads, and says why.
	t.Setenv("PATH", t.TempDir())
	c.reload()
	if c.offered() != nil || c.problem() == "" || seen("info") != 2 {
		t.Fatalf("offered without rclone: %v %q", c.offered(), c.problem())
	}
	t.Setenv("PATH", bin)
	c.reload()
	if c.offered() == nil || c.problem() != "" || seen("info") != 3 {
		t.Fatal("not offered after rclone was installed")
	}
	// The command line switches a running device's service.
	if err := cmdDownload([]string{"disable"}); err != nil {
		t.Fatal(err)
	}
	c.reload()
	if c.offered() != nil || seen("info") != 4 || call("GET", "/api/state").Code != 404 {
		t.Fatal("still offered after disable")
	}
	if _, err := os.Stat(filepath.Join(dir, "downloads", "saved", "inbox", "demo")); err != nil {
		t.Fatal("downloaded file removed")
	}
	if err := cmdDownload([]string{"enable", "-remote", "family:", "-auto", "/inbox/"}); err != nil {
		t.Fatal(err)
	}
	c.reload()
	var state struct {
		Auto         string
		CloudEnabled bool
	}
	json.Unmarshal(call("GET", "/api/state").Body.Bytes(), &state)
	if !state.CloudEnabled || state.Auto != "inbox" {
		t.Fatalf("state %+v", state)
	}
	if err := cmdDownload([]string{"enable", "-remote", "bad name"}); err == nil {
		t.Fatal("bad remote accepted")
	}
	if cmdDownload([]string{"status"}) != nil || cmdDownload(nil) == nil {
		t.Fatal("status or usage")
	}
	var _ http.Handler = h
}

func TestExtendPath(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX paths")
	}
	t.Setenv("PATH", "/usr/bin:/usr/local/bin")
	extendPath()
	if got := os.Getenv("PATH"); got != "/usr/bin:/usr/local/bin:/opt/homebrew/bin" {
		t.Fatal(got)
	}
}
