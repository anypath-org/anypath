package main

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestCloudProfile(t *testing.T) {
	for _, bad := range []string{`{"account":"C"}`, `{"account":":local:"}`, `{"account":"foo:/tmp"}`, `{"account":"home","auto":"../escape"}`, `{"account":"home","folder":"/tmp"}`, `{"account":"home","folder":"x/../y"}`, `{"account":"home","folder":"x\\y"}`, `{"account":"home","folder":"a:b"}`} {
		if _, err := parseProfile([]byte(bad)); err == nil {
			t.Fatal("accepted", bad)
		}
	}
	p, err := parseProfile([]byte(`{"account":"home","auto":"photos","folder":"archive"}`))
	if err != nil || p.remote != "home:" || p.auto != "photos" || p.folder != "archive" {
		t.Fatal("bad profile", err)
	}
	dir := t.TempDir()
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	a := &Agent{root: root, refresh: make(chan struct{}, 1), tasks: map[string]*Task{}, queue: make(chan job, 10)}
	a.configure(p)
	ctx, cancel := context.WithCancel(context.Background())
	a.cancelScan = cancel
	rev := a.revision
	a.index(rev, []File{{"photos/a", 2}, {"photos-old/a", 2}}, nil)
	if len(a.queue) != 1 || len(a.cloud) != 2 {
		t.Fatal("wrong automatic queue")
	}
	a.configure(cloudProfile{})
	select {
	case <-ctx.Done():
	case <-time.After(time.Second):
		t.Fatal("scan still running")
	}
	a.index(rev, []File{{"photos/late", 2}}, nil)
	if len(a.cloud) != 0 || len(a.queue) != 1 || a.enqueue(File{"photos/new", 2}) {
		t.Fatal("disabled service enqueued files")
	}
	j := <-a.queue
	if j.src != "home:photos/a" || j.Path != "archive/photos/a" || a.tasks[j.Path] == nil {
		t.Fatal("lost queued destination")
	}
	a.configure(p)
	if a.remote != "home:" {
		t.Fatal("not restarted")
	}
}

func TestManagedScan(t *testing.T) {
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
	root, err := os.OpenRoot(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	a := &Agent{root: root, tasks: map[string]*Task{}, queue: make(chan job, 3), refresh: make(chan struct{}, 1)}
	a.configure(cloudProfile{remote: "other:", managed: true})
	a.scan()
	if len(a.cloud) != 0 || a.warning == "" {
		t.Fatal("unapproved remote")
	}
	a.configure(cloudProfile{remote: "family:", managed: true, auto: "inbox", folder: "saved"})
	a.scan()
	if len(a.queue) != 1 {
		t.Fatal("auto download missing")
	}
	a.configure(cloudProfile{})
	j := <-a.queue
	if err := a.download(j, a.tasks[j.Path]); err != nil {
		t.Fatal(err)
	}
	b, err := root.ReadFile("saved/inbox/demo")
	if err != nil || string(b) != "demo" {
		t.Fatal("download not preserved")
	}
}
