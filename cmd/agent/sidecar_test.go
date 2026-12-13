package main

import (
	"strings"
	"testing"
	"time"
)

func TestSidecar(t *testing.T) {
	key := strings.Repeat("k", 48)
	done := make(chan struct{})
	got, err := sidecar(strings.NewReader(key+"\n"), func() { close(done) })
	if err != nil || got != key {
		t.Fatal("pipe credential")
	}
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("parent close ignored")
	}
	for _, s := range []string{"short\n", key, key + "\r\n", strings.Repeat("k", 2000) + "\n"} {
		if _, err := sidecar(strings.NewReader(s), func() {}); err == nil {
			t.Fatal("invalid key")
		}
	}
}
