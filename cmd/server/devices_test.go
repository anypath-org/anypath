package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"anypath/internal/mesh"
)

type fakeMesh struct {
	mu       sync.Mutex
	joined   []string
	removed  []string
	accounts []string
}

func (m *fakeMesh) join(_ context.Context, account, device string) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.joined = append(m.joined, account+"/"+device)
	return "hskey-test", nil
}
func (m *fakeMesh) remove(_ context.Context, account, device string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.removed = append(m.removed, account+"/"+device)
	return nil
}
func (m *fakeMesh) removeAccount(_ context.Context, account string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.accounts = append(m.accounts, account)
	return nil
}

type issued struct{ ID, Credential string }

func (u *user) deviceLogin(email, password, name string) (int, issued) {
	u.f.t.Helper()
	code, body, _ := u.do("POST", "/api/device/login", `{"email":"`+email+`","password":"`+password+`","name":"`+name+`","platform":"server"}`)
	var d issued
	json.Unmarshal([]byte(body), &d)
	return code, d
}

func (u *user) registerDevice(name, platform string) issued {
	u.f.t.Helper()
	code, body, _ := u.do("POST", "/api/devices", `{"name":"`+name+`","platform":"`+platform+`"}`)
	if code != 201 {
		u.f.t.Fatalf("register device: %d %s", code, body)
	}
	var d issued
	json.Unmarshal([]byte(body), &d)
	return d
}

type listed struct {
	ID       string
	Name     string
	Platform string
	Online   bool
	Self     bool
}

func (u *user) devices(header ...string) []listed {
	u.f.t.Helper()
	code, body, _ := u.do("GET", "/api/devices", "", header...)
	if code != 200 {
		u.f.t.Fatalf("devices: %d %s", code, body)
	}
	var out []listed
	json.Unmarshal([]byte(body), &out)
	return out
}

// files stands in for a plugin service: GET /svc/files/m/video.mp4 serves
// size bytes; writes describe what arrived.
type files struct{ data []byte }

func (f files) Services() []string { return []string{"files"} }
func (f files) Service(name string) http.Handler {
	if name != "files" {
		return nil
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "GET" && r.URL.Path == "/svc/files/m/video.mp4" {
			http.ServeContent(w, r, "video.mp4", time.Time{}, bytes.NewReader(f.data))
			return
		}
		b, _ := io.ReadAll(r.Body)
		json.NewEncoder(w).Encode(map[string]any{"method": r.Method, "peer": r.Header.Get("X-AnyPath-Peer"), "size": len(b), "match": r.Header.Get("If-None-Match")})
	})
}

// startNode runs a real device against the fixture server, publishing a
// files service of size bytes when size > 0.
func (f *accountsFixture) startNode(d issued, size int) (*mesh.Node, chan error) {
	f.t.Helper()
	return f.startNodeOn(d, size, "")
}

// startNodeOn is startNode for a device program that reports platform.
func (f *accountsFixture) startNodeOn(d issued, size int, platform string) (*mesh.Node, chan error) {
	f.t.Helper()
	dir := f.t.TempDir()
	if err := mesh.SaveCredential(dir, mesh.Credential{ID: d.ID, Credential: d.Credential}); err != nil {
		f.t.Fatal(err)
	}
	cfg := mesh.Config{Server: f.server.URL, Dir: dir, Platform: platform}
	if size > 0 {
		data := make([]byte, size)
		for i := range data {
			data[i] = byte(i % 251)
		}
		cfg.Services = files{data}
	}
	n, err := mesh.New(cfg)
	if err != nil {
		f.t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- n.Run(ctx) }()
	f.t.Cleanup(cancel)
	return n, done
}

func (u *user) waitOnline(id string, want bool) {
	u.f.t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		for _, d := range u.devices() {
			if d.ID == id && d.Online == want {
				return
			}
		}
		if time.Now().After(deadline) {
			u.f.t.Fatalf("device %s online != %v", id, want)
		}
		time.Sleep(50 * time.Millisecond)
	}
}

func TestDeviceLogin(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.0.0.1")
	u.register("owner@example.com", "password123")
	cli := f.user("10.0.0.2")
	if code, _ := cli.deviceLogin("owner@example.com", "wrong-password", "VPS"); code != 401 {
		t.Fatalf("wrong password: %d", code)
	}
	if code, _, _ := cli.do("POST", "/api/device/login", `{"email":"owner@example.com","password":"password123","name":"","platform":"server"}`); code != 400 {
		t.Fatalf("empty name: %d", code)
	}
	code, d := cli.deviceLogin("owner@example.com", "password123", "VPS")
	if code != 201 || len(d.ID) != 32 || !strings.HasPrefix(d.Credential, "apd_") {
		t.Fatalf("login: %d %+v", code, d)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		f.mail.mu.Lock()
		var notice bool
		for _, m := range f.mail.sent {
			notice = notice || (m.to == "owner@example.com" && strings.Contains(m.subject, "新设备") && strings.Contains(m.body, "VPS"))
		}
		f.mail.mu.Unlock()
		if notice {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("no new device notice")
		}
		time.Sleep(20 * time.Millisecond)
	}
	auth := []string{"Authorization", "Bearer " + d.Credential}
	if code, _, _ := cli.do("GET", "/api/session", "", auth...); code != 401 {
		t.Errorf("device read records: %d", code)
	}
	if code, _, _ := cli.do("POST", "/api/account/password", `{"password":"password123","new":"password456"}`, auth...); code != 401 {
		t.Errorf("device changed password: %d", code)
	}
	if code, _, _ := cli.do("POST", "/api/devices", `{"name":"x","platform":"linux"}`, auth...); code != 401 {
		t.Errorf("device registered another device: %d", code)
	}
	list := cli.devices(auth...)
	if len(list) != 1 || !list[0].Self || list[0].Name != "VPS" {
		t.Fatalf("list %+v", list)
	}
}

func TestDevicesOnlineAndRelay(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.0.0.1")
	u.register("owner@example.com", "password123")
	other := f.user("10.0.0.9")
	other.register("other@example.com", "password123")
	a := u.registerDevice("Desktop", "windows")
	b := u.registerDevice("Server", "server")
	f.startNode(a, 0)
	_, bDone := f.startNode(b, 4000)
	u.waitOnline(a.ID, true)
	u.waitOnline(b.ID, true)
	if len(u.devices()) != 2 {
		t.Fatal("expected two devices")
	}
	// Both online at once; the browser reads a shared file through the server.
	code, body, h := u.do("GET", "/api/devices/"+b.ID+"/svc/files/m/video.mp4", "", "Range", "bytes=1000-1999")
	if code != 206 || len(body) != 1000 || h.Get("Content-Range") != "bytes 1000-1999/4000" {
		t.Fatalf("relay: %d len %d %q", code, len(body), h.Get("Content-Range"))
	}
	// A device may use the relay with its credential too; the service
	// learns which device asks, or that it is the web session.
	var got struct {
		Method, Peer, Match string
		Size                int
	}
	code, body, _ = u.do("PUT", "/api/devices/"+b.ID+"/svc/files/m/new.txt?offset=0", "hello", "Authorization", "Bearer "+a.Credential, "If-None-Match", "*", "X-AnyPath-Peer", "forged")
	json.Unmarshal([]byte(body), &got)
	if code != 200 || got.Method != "PUT" || got.Peer != a.ID || got.Size != 5 || got.Match != "*" {
		t.Fatalf("device upload: %d %s", code, body)
	}
	for _, method := range []string{"POST", "DELETE"} {
		code, body, _ = u.do(method, "/api/devices/"+b.ID+"/svc/files/m/x", "")
		json.Unmarshal([]byte(body), &got)
		if code != 200 || got.Method != method || got.Peer != "session" {
			t.Fatalf("session %s: %d %s", method, code, body)
		}
	}
	// Other accounts cannot see or reach the device.
	for _, method := range []string{"GET", "PUT"} {
		if code, _, _ := other.do(method, "/api/devices/"+b.ID+"/svc/files/m/video.mp4", "x"); code != 404 {
			t.Fatalf("other account %s: %d", method, code)
		}
	}
	if len(other.devices()) != 0 {
		t.Fatal("other account lists devices")
	}
	if code, _, _ := other.do("DELETE", "/api/devices/"+b.ID, ""); code != 404 {
		t.Fatalf("other account revoked: %d", code)
	}
	// A device may only remove itself.
	if code, _, _ := u.do("DELETE", "/api/devices/"+b.ID, "", "Authorization", "Bearer "+a.Credential); code != 403 {
		t.Fatalf("device removed another: %d", code)
	}
	// Revocation disconnects at once and the credential stops working.
	// Native clients use the POST form.
	if code, _, _ := u.do("POST", "/api/devices/"+b.ID+"/revoke", ""); code != 204 {
		t.Fatalf("revoke: %d", code)
	}
	select {
	case err := <-bDone:
		if !errors.Is(err, mesh.ErrRevoked) {
			t.Fatalf("node ended with %v", err)
		}
	case <-time.After(15 * time.Second):
		t.Fatal("revoked device kept running")
	}
	if code, _, _ := u.do("GET", "/api/devices/"+b.ID+"/svc/files/", ""); code != 404 {
		t.Fatalf("revoked device reachable: %d", code)
	}
	if len(u.devices()) != 1 {
		t.Fatal("revoked device still listed")
	}
}

func TestRelayLimits(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.0.0.1")
	u.register("owner@example.com", "password123")
	d := u.registerDevice("Server", "server")
	f.startNode(d, 60000)
	u.waitOnline(d.ID, true)
	f.svc.relayRate = 100000
	f.svc.relayMonthly = 100000
	start := time.Now()
	code, body, _ := u.do("GET", "/api/devices/"+d.ID+"/svc/files/m/video.mp4", "")
	if code != 200 || len(body) != 60000 {
		t.Fatalf("relay: %d len %d", code, len(body))
	}
	if time.Since(start) < 400*time.Millisecond {
		t.Errorf("60 KB at 100 KB/s took %v", time.Since(start))
	}
	// Uploads are throttled and counted too.
	start = time.Now()
	code, _, _ = u.do("PUT", "/api/devices/"+d.ID+"/svc/files/m/up.bin", strings.Repeat("x", 30000))
	if code != 200 || time.Since(start) < 200*time.Millisecond {
		t.Fatalf("upload: %d in %v", code, time.Since(start))
	}
	var used int64
	f.svc.db.QueryRow("SELECT bytes FROM relay_usage").Scan(&used)
	if used < 90000 {
		t.Fatalf("usage %d", used)
	}
	u.do("GET", "/api/devices/"+d.ID+"/svc/files/m/video.mp4", "")
	for _, method := range []string{"GET", "PUT"} {
		if code, _, _ := u.do(method, "/api/devices/"+d.ID+"/svc/files/m/video.mp4", "x"); code != 429 {
			t.Fatalf("over monthly volume %s: %d", method, code)
		}
	}
}

func TestPasswordChangeDropsDevices(t *testing.T) {
	f := newAccountsFixture(t)
	fm := &fakeMesh{}
	f.svc.mesh, f.svc.meshURL = fm, "https://mesh.example.com"
	u := f.user("10.0.0.1")
	u.register("owner@example.com", "password123")
	d := u.registerDevice("Server", "server")
	_, done := f.startNode(d, 0)
	u.waitOnline(d.ID, true)
	if code, _, _ := u.do("POST", "/api/account/password", `{"password":"password123","new":"password456"}`); code != 204 {
		t.Fatalf("change password: %d", code)
	}
	select {
	case err := <-done:
		if !errors.Is(err, mesh.ErrRevoked) {
			t.Fatalf("node ended with %v", err)
		}
	case <-time.After(15 * time.Second):
		t.Fatal("device survived password change")
	}
	if len(u.devices()) != 0 {
		t.Fatal("devices remain after password change")
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		fm.mu.Lock()
		n := len(fm.accounts)
		fm.mu.Unlock()
		if n == 1 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("private network not cleared")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestMeshJoin(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.0.0.1")
	u.register("owner@example.com", "password123")
	d := u.registerDevice("Laptop", "macos")
	auth := []string{"Authorization", "Bearer " + d.Credential}
	if code, _, _ := u.do("POST", "/api/mesh/join", "{}", auth...); code != 503 {
		t.Fatalf("disabled: %d", code)
	}
	fm := &fakeMesh{}
	f.svc.mesh, f.svc.meshURL = fm, "https://mesh.example.com"
	if code, _, _ := u.do("POST", "/api/mesh/join", "{}"); code != 401 {
		t.Fatalf("session join: %d", code)
	}
	code, body, _ := u.do("POST", "/api/mesh/join", "{}", auth...)
	var j struct{ Control, Key, Hostname string }
	json.Unmarshal([]byte(body), &j)
	if code != 200 || j.Control != "https://mesh.example.com" || j.Key != "hskey-test" || j.Hostname != d.ID {
		t.Fatalf("join: %d %s", code, body)
	}
	if code, _, _ := u.do("DELETE", "/api/devices/"+d.ID, ""); code != 204 {
		t.Fatalf("revoke: %d", code)
	}
	fm.mu.Lock()
	defer fm.mu.Unlock()
	if len(fm.removed) != 1 || !strings.HasSuffix(fm.removed[0], "/"+d.ID) {
		t.Fatalf("removed %v", fm.removed)
	}
}

func TestDeviceLimit(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.0.0.1")
	u.register("owner@example.com", "password123")
	for i := 0; i < maxDevices; i++ {
		u.registerDevice("d", "linux")
	}
	if code, _, _ := u.do("POST", "/api/devices", `{"name":"d","platform":"linux"}`); code != 409 {
		t.Fatalf("over limit: %d", code)
	}
}

// TestMeshLive joins two real devices to a real Headscale. Set
// HEADSCALE_TEST_API, HEADSCALE_TEST_KEY and HEADSCALE_TEST_PUBLIC.
func TestMeshLive(t *testing.T) {
	api, key, public := os.Getenv("HEADSCALE_TEST_API"), os.Getenv("HEADSCALE_TEST_KEY"), os.Getenv("HEADSCALE_TEST_PUBLIC")
	if api == "" || key == "" || public == "" {
		t.Skip("HEADSCALE_TEST_* not set")
	}
	f := newAccountsFixture(t)
	hs := &headscale{api: strings.TrimSuffix(api, "/") + "/api/v1", key: key, client: &http.Client{Timeout: 15 * time.Second}}
	f.svc.mesh, f.svc.meshURL = hs, public
	u := f.user("10.0.0.1")
	u.register("live@example.com", "password123")
	a := u.registerDevice("A", "linux")
	b := u.registerDevice("B", "server")
	na, _ := f.startNode(a, 0)
	f.startNode(b, 3<<20)
	t.Cleanup(func() {
		var account string
		f.svc.db.QueryRow("SELECT account FROM devices WHERE id=$1", a.ID).Scan(&account)
		hs.removeAccount(context.Background(), account)
	})
	deadline := time.Now().Add(90 * time.Second)
	for {
		st := na.Status()
		resp, err := http.Get(st.Proxy + "/d/" + b.ID + "/files/m/video.mp4?t=" + st.Token)
		if err == nil {
			body, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			route := resp.Header.Get("X-AnyPath-Route")
			if resp.StatusCode == 200 && len(body) == 3<<20 && route != "server" {
				t.Logf("fetched over %s", route)
				return
			}
		}
		if time.Now().After(deadline) {
			t.Fatalf("no private network route; mesh state %q", na.Status().Mesh)
		}
		time.Sleep(time.Second)
	}
}

func TestRenameDevice(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.0.0.1")
	u.register("owner@example.com", "password123")
	other := f.user("10.0.0.9")
	other.register("other@example.com", "password123")
	a := u.registerDevice("BRT-AN00", "android")
	b := u.registerDevice("PC", "windows")
	name := func(id string) string {
		for _, d := range u.devices() {
			if d.ID == id {
				return d.Name
			}
		}
		return ""
	}
	rename := func(c *user, id, body string, header ...string) int {
		code, _, _ := c.do("POST", "/api/devices/"+id+"/name", body, header...)
		return code
	}
	if code := rename(u, a.ID, `{"name":"平板"}`); code != 204 || name(a.ID) != "平板" {
		t.Fatalf("rename: %d %q", code, name(a.ID))
	}
	for _, bad := range []string{`{"name":""}`, `{"name":" 平板"}`, `{"name":"a\u0001"}`, `{"name":"` + strings.Repeat("长", 49) + `"}`, `x`} {
		if code := rename(u, a.ID, bad); code != 400 || name(a.ID) != "平板" {
			t.Fatalf("bad %s: %d %q", bad, code, name(a.ID))
		}
	}
	if code := rename(u, a.ID, `{"name":"`+strings.Repeat("长", 48)+`"}`); code != 204 {
		t.Fatalf("48 chars: %d", code)
	}
	// A device may rename only itself.
	auth := []string{"Authorization", "Bearer " + a.Credential}
	if code := rename(u, b.ID, `{"name":"x"}`, auth...); code != 403 || name(b.ID) != "PC" {
		t.Fatalf("device renamed another: %d", code)
	}
	if code := rename(u, a.ID, `{"name":"我的平板"}`, auth...); code != 204 || name(a.ID) != "我的平板" {
		t.Fatalf("device renamed itself: %d", code)
	}
	// Other accounts cannot tell whether the device exists.
	if code := rename(other, b.ID, `{"name":"x"}`); code != 404 || name(b.ID) != "PC" {
		t.Fatalf("other account: %d", code)
	}
	if code := rename(u, strings.Repeat("0", 32), `{"name":"x"}`); code != 404 {
		t.Fatalf("missing device: %d", code)
	}
}

// 设备程序上报运行系统: a device logged in by an older agent as "server"
// takes the system its agent reports when it connects.
func TestDevicePlatformOnConnect(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.0.0.1")
	u.register("owner@example.com", "password123")
	old := u.registerDevice("Rd-Test", "server")
	odd := u.registerDevice("Box", "server")
	quiet := u.registerDevice("Desktop", "windows")
	f.startNodeOn(old, 0, "linux")
	f.startNodeOn(odd, 0, "plan9")
	f.startNode(quiet, 0)
	for _, d := range []issued{old, odd, quiet} {
		u.waitOnline(d.ID, true)
	}
	got := map[string]string{}
	for _, d := range u.devices() {
		got[d.ID] = d.Platform
	}
	if got[old.ID] != "linux" || got[odd.ID] != "server" || got[quiet.ID] != "windows" {
		t.Fatalf("platforms %v", got)
	}
}
