package main

import (
	"strings"
	"testing"
	"time"
)

func TestSidecar(t *testing.T) {
	key := strings.Repeat("k", 48)
	done := make(chan struct{})
	got, err := sidecar(strings.NewReader(key+"\n"), func() { close(done) }, nil)
	if err != nil || got != key {
		t.Fatal("pipe credential")
	}
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("parent close ignored")
	}
	for _, s := range []string{"short\n", key, key + "\r\n", strings.Repeat("k", 2000) + "\n"} {
		if _, err := sidecar(strings.NewReader(s), func() {}, nil); err == nil {
			t.Fatal("invalid key")
		}
	}
}

func TestPipeControl(t *testing.T) {
	key := strings.Repeat("k", 48)
	done := make(chan struct{})
	var commands []string
	_, err := sidecar(strings.NewReader(key+"\nnull\n{}\n"), func() { close(done) }, func(line []byte) { commands = append(commands, string(line)) })
	if err != nil {
		t.Fatal(err)
	}
	<-done
	if strings.Join(commands, "/") != "null/{}" {
		t.Fatal("control stream lost or exposed credential")
	}
}
