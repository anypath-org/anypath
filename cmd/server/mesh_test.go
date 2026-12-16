package main

import (
	"anypath/internal/config"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"tailscale.com/tsnet"
)

// fakeHeadscale implements the REST calls the account server uses.
type fakeHeadscale struct {
	mu    sync.Mutex
	users map[string]string // name -> id
	nodes map[string]hsNode // id -> node
	owner map[string]string // node id -> user name
	keys  []map[string]any
	seq   int
}

func (h *fakeHeadscale) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if r.Header.Get("Authorization") != "Bearer api-key" {
		http.Error(w, "unauthorized", 401)
		return
	}
	next := func() string { h.seq++; return strings.Repeat("1", 1) + string(rune('0'+h.seq%10)) + time.Now().Format("150405.000000") }
	switch {
	case r.Method == "GET" && r.URL.Path == "/api/v1/user":
		out := []hsUser{}
		if id, ok := h.users[r.URL.Query().Get("name")]; ok {
			out = append(out, hsUser{ID: id, Name: r.URL.Query().Get("name")})
		}
		json.NewEncoder(w).Encode(map[string]any{"users": out})
	case r.Method == "POST" && r.URL.Path == "/api/v1/user":
		var b struct{ Name string }
		json.NewDecoder(r.Body).Decode(&b)
		id := next()
		h.users[b.Name] = id
		json.NewEncoder(w).Encode(map[string]any{"user": hsUser{ID: id, Name: b.Name}})
	case r.Method == "POST" && r.URL.Path == "/api/v1/preauthkey":
		var b map[string]any
		json.NewDecoder(r.Body).Decode(&b)
		h.keys = append(h.keys, b)
		json.NewEncoder(w).Encode(map[string]any{"preAuthKey": map[string]any{"key": "hskey-auth-x"}})
	case r.Method == "GET" && r.URL.Path == "/api/v1/node":
		out := []hsNode{}
		for id, n := range h.nodes {
			if h.owner[id] == r.URL.Query().Get("user") {
				out = append(out, n)
			}
		}
		json.NewEncoder(w).Encode(map[string]any{"nodes": out})
	case r.Method == "DELETE" && strings.HasPrefix(r.URL.Path, "/api/v1/node/"):
		delete(h.nodes, strings.TrimPrefix(r.URL.Path, "/api/v1/node/"))
		w.Write([]byte("{}"))
	case r.Method == "DELETE" && strings.HasPrefix(r.URL.Path, "/api/v1/user/"):
		id := strings.TrimPrefix(r.URL.Path, "/api/v1/user/")
		for name, uid := range h.users {
			if uid == id {
				delete(h.users, name)
			}
		}
		w.Write([]byte("{}"))
	default:
		http.NotFound(w, r)
	}
}

func TestHeadscaleClient(t *testing.T) {
	fake := &fakeHeadscale{users: map[string]string{}, nodes: map[string]hsNode{}, owner: map[string]string{}}
	srv := httptest.NewServer(fake)
	defer srv.Close()
	t.Setenv("MESH_CONTROL_URL", "https://mesh.example.com")
	t.Setenv("MESH_API_URL", srv.URL)
	t.Setenv("MESH_API_KEY", "api-key")
	m, public, err := meshSettings()
	if err != nil || public != "https://mesh.example.com" {
		t.Fatal(err, public)
	}
	ctx := context.Background()
	// A stale node of the same device is removed before a new key is issued.
	fake.nodes["n1"] = hsNode{ID: "n1", Name: "dev1"}
	fake.owner["n1"] = meshUser("acc")
	fake.nodes["n2"] = hsNode{ID: "n2", Name: "dev2"}
	fake.owner["n2"] = meshUser("acc")
	key, err := m.join(ctx, "acc", "dev1")
	if err != nil || key != "hskey-auth-x" {
		t.Fatal(err, key)
	}
	if _, ok := fake.users[meshUser("acc")]; !ok {
		t.Fatal("user not created")
	}
	if _, ok := fake.nodes["n1"]; ok {
		t.Fatal("stale node kept")
	}
	if k := fake.keys[0]; k["reusable"] != false || k["ephemeral"] != false || k["user"] != fake.users[meshUser("acc")] {
		t.Fatalf("key request %v", k)
	}
	if err := m.remove(ctx, "acc", "dev2"); err != nil || len(fake.nodes) != 0 {
		t.Fatal(err, fake.nodes)
	}
	if err := m.removeAccount(ctx, "acc"); err != nil || len(fake.users) != 0 {
		t.Fatal(err, fake.users)
	}
	// Missing account is not an error.
	if err := m.removeAccount(ctx, "none"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("MESH_CONTROL_URL", "http://mesh.example.com")
	if _, _, err := meshSettings(); err == nil {
		t.Fatal("accepted http control URL")
	}
	t.Setenv("MESH_API_KEY", "")
	t.Setenv("MESH_CONTROL_URL", "https://mesh.example.com")
	if _, _, err := meshSettings(); err == nil {
		t.Fatal("accepted missing key")
	}
}

// TestHeadscaleLive runs against a real Headscale when HEADSCALE_TEST_API and
// HEADSCALE_TEST_KEY are set.
func TestHeadscaleLive(t *testing.T) {
	api, key := os.Getenv("HEADSCALE_TEST_API"), os.Getenv("HEADSCALE_TEST_KEY")
	if api == "" || key == "" {
		t.Skip("HEADSCALE_TEST_API not set")
	}
	h := &headscale{api: strings.TrimSuffix(api, "/") + "/api/v1", key: key, client: http.DefaultClient}
	ctx := context.Background()
	account := "livetest" + randomHex(4)
	k, err := h.join(ctx, account, randomHex(16))
	if err != nil || !strings.HasPrefix(k, "hskey-") {
		t.Fatal(err, k)
	}
	if err := h.removeAccount(ctx, account); err != nil {
		t.Fatal(err)
	}
	if id, err := h.user(ctx, account, false); err != nil || id != "" {
		t.Fatal("user remains", id, err)
	}
}

// TestRelayReloadLive checks that devices already in the network receive a
// relay added to the space configuration, without a client update. It needs a
// Headscale reading HEADSCALE_TEST_DERP_FILE from derp.paths with
// auto_update_enabled, and its control URL in HEADSCALE_TEST_CONTROL.
func TestRelayReloadLive(t *testing.T) {
	api, key := os.Getenv("HEADSCALE_TEST_API"), os.Getenv("HEADSCALE_TEST_KEY")
	control, file := os.Getenv("HEADSCALE_TEST_CONTROL"), os.Getenv("HEADSCALE_TEST_DERP_FILE")
	if api == "" || key == "" || control == "" || file == "" {
		t.Skip("HEADSCALE_TEST_CONTROL not set")
	}
	t.Cleanup(config.Reset)
	t.Setenv("DERP_MAP_FILE", file)
	cfg := filepath.Join(t.TempDir(), "anypath.toml")
	relays := "[[relays]]\nregion = \"one\"\nhost = \"one.example.org\"\n"
	os.WriteFile(cfg, []byte(relays), 0600)
	if err := reloadRelays(cfg); err != nil {
		t.Fatal(err)
	}
	h := &headscale{api: strings.TrimSuffix(api, "/") + "/api/v1", key: key, client: http.DefaultClient}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	account := "relaytest" + randomHex(4)
	auth, err := h.join(ctx, account, randomHex(16))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { h.removeAccount(context.Background(), account) })
	s := &tsnet.Server{Dir: t.TempDir(), ControlURL: control, AuthKey: auth, Hostname: "relaytest", Ephemeral: true, Logf: func(string, ...any) {}}
	defer s.Close()
	if _, err := s.Up(ctx); err != nil {
		t.Fatal(err)
	}
	lc, err := s.LocalClient()
	if err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	wait := func(code string) {
		t.Helper()
		for {
			if m, err := lc.CurrentDERPMap(ctx); err == nil && m != nil {
				for _, r := range m.Regions {
					if r.RegionCode == code {
						t.Logf("region %s %d after %v; regions %d", code, r.RegionID, time.Since(start), len(m.Regions))
						return
					}
				}
			}
			select {
			case <-ctx.Done():
				t.Fatalf("relay %s never arrived", code)
			case <-time.After(time.Second):
			}
		}
	}
	wait("one")
	os.WriteFile(cfg, []byte(relays+"[[relays]]\nregion = \"two\"\nhost = \"two.example.org\"\n"), 0600)
	if err := reloadRelays(cfg); err != nil {
		t.Fatal(err)
	}
	start = time.Now()
	wait("two")
}
