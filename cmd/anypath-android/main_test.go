package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"anypath/internal/mesh"
)

func TestLibrary(t *testing.T) {
	// Account server that rejects the credential: the node reports revocation.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
	}))
	defer srv.Close()
	if status() != "null" {
		t.Fatal("status before start")
	}
	if !strings.Contains(start(`{"server":"`+srv.URL+`","dir":"relative"}`), `"error"`) {
		t.Fatal("relative directory accepted")
	}
	dir := t.TempDir()
	cfg, _ := json.Marshal(mesh.Start{Server: srv.URL, Dir: dir, Credential: &mesh.Credential{ID: strings.Repeat("c", 32), Credential: "apd_x"}})
	// An Android app has no home, cache or writable temporary directory;
	// the network library panics without a place for its state.
	t.Setenv("TS_LOGS_DIR", "")
	t.Setenv("TMPDIR", "")
	var first mesh.Report
	json.Unmarshal([]byte(start(string(cfg))), &first)
	for _, name := range []string{"TS_LOGS_DIR", "TMPDIR"} {
		d := os.Getenv(name)
		if fi, err := os.Stat(d); err != nil || !fi.IsDir() || !strings.HasPrefix(d, dir+string(os.PathSeparator)) {
			t.Fatalf("%s = %q", name, d)
		}
	}
	if first.Status == nil || first.Status.ID != strings.Repeat("c", 32) {
		t.Fatalf("first %+v", first)
	}
	deadline := time.Now().Add(10 * time.Second)
	for !strings.Contains(status(), `"revoked":true`) {
		if time.Now().After(deadline) {
			t.Fatalf("status %s", status())
		}
		time.Sleep(50 * time.Millisecond)
	}
	stop()
	if status() != "null" {
		t.Fatal("status after stop")
	}
}
