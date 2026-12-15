package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"anypath/internal/mesh"

	"github.com/coder/websocket"
	"golang.org/x/net/http2"
)

// downloadNode is a real device with a stand-in download service that
// answers with its own name.
type downloadNode struct {
	*mesh.Node
	on    atomic.Bool
	mu    sync.Mutex
	calls []string
	stop  context.CancelFunc
}

func (f *accountsFixture) downloadNode(d issued, name string) *downloadNode {
	f.t.Helper()
	dir := f.t.TempDir()
	if err := mesh.SaveCredential(dir, mesh.Credential{ID: d.ID, Credential: d.Credential}); err != nil {
		f.t.Fatal(err)
	}
	dn := &downloadNode{}
	dn.on.Store(true)
	n, err := mesh.New(mesh.Config{Server: f.server.URL, Dir: dir,
		Services: map[string]http.Handler{"cloud": http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			dn.mu.Lock()
			dn.calls = append(dn.calls, r.Method+" "+r.URL.RequestURI())
			dn.mu.Unlock()
			if r.URL.Path == "/api/file" {
				w.Header().Set("Content-Disposition", "attachment")
				http.ServeContent(w, r, "f.bin", time.Time{}, strings.NewReader("0123456789"))
				return
			}
			io.WriteString(w, name)
		})},
		Offered: func() []string {
			if dn.on.Load() {
				return []string{"cloud"}
			}
			return nil
		}})
	if err != nil {
		f.t.Fatal(err)
	}
	dn.Node = n
	ctx, cancel := context.WithCancel(context.Background())
	dn.stop = cancel
	go n.Run(ctx)
	f.t.Cleanup(cancel)
	return dn
}

type deviceRow struct {
	ID         string
	Online     bool
	Services   []string
	Downloader bool
}

func (u *user) waitDevice(id string, ok func(deviceRow) bool) {
	u.f.t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		_, body, _ := u.do("GET", "/api/devices", "")
		var rows []deviceRow
		json.Unmarshal([]byte(body), &rows)
		for _, d := range rows {
			if d.ID == id && ok(d) {
				return
			}
		}
		if time.Now().After(deadline) {
			u.f.t.Fatalf("device %s never matched: %s", id, body)
		}
		time.Sleep(30 * time.Millisecond)
	}
}

func offers(d deviceRow) bool    { return d.Online && len(d.Services) == 2 && d.Services[1] == "cloud" }
func current(d deviceRow) bool   { return d.Downloader }
func isOffline(d deviceRow) bool { return !d.Online && len(d.Services) == 0 }

func (u *user) state() (int, string) {
	c, body, _ := u.do("GET", "/api/state", "")
	return c, strings.TrimSpace(body)
}

func TestDownloaderSelection(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.1.0.1")
	u.register("dl@example.com", "password123")
	other := f.user("10.1.0.9")
	other.register("dl-other@example.com", "password123")
	if c, _ := u.state(); c != 503 {
		t.Fatalf("no device: %d", c)
	}
	a, b := u.registerDevice("Mac", "macos"), u.registerDevice("Server", "server")
	na, nb := f.downloadNode(a, "mac"), f.downloadNode(b, "server")
	u.waitDevice(a.ID, offers)
	u.waitDevice(b.ID, offers)
	// Not chosen: the earliest device that offers the service.
	if c, body := u.state(); c != 200 || body != "mac" {
		t.Fatalf("default downloader: %d %q", c, body)
	}
	u.waitDevice(a.ID, current)
	// Chosen: only that device serves and receives commands.
	if c, _, _ := other.do("POST", "/api/devices/"+b.ID+"/downloader", ""); c != 404 {
		t.Fatalf("other account chose a device: %d", c)
	}
	if c, _, _ := f.user("10.1.0.2").do("POST", "/api/devices/"+b.ID+"/downloader", "", "Authorization", "Bearer "+a.Credential); c != 401 {
		t.Fatalf("device credential chose the downloader: %d", c)
	}
	if c, _, _ := u.do("POST", "/api/devices/"+b.ID+"/downloader", ""); c != 204 {
		t.Fatalf("choose: %d", c)
	}
	u.waitDevice(b.ID, current)
	if c, body := u.state(); c != 200 || body != "server" {
		t.Fatalf("chosen downloader: %d %q", c, body)
	}
	if c, _, _ := u.do("POST", "/api/download?path=a%2Fb.mkv", ""); c != 200 {
		t.Fatalf("download: %d", c)
	}
	if c, _, _ := u.do("POST", "/api/refresh", ""); c != 200 {
		t.Fatalf("refresh: %d", c)
	}
	c, body, h := u.do("GET", "/api/file?path=x&save", "", "Range", "bytes=2-4")
	if c != 206 || body != "234" || h.Get("Content-Disposition") != "attachment" {
		t.Fatalf("file: %d %q %q", c, body, h.Get("Content-Disposition"))
	}
	nb.mu.Lock()
	calls := strings.Join(nb.calls, "\n")
	nb.mu.Unlock()
	for _, want := range []string{"POST /api/download?path=a%2Fb.mkv", "POST /api/refresh", "GET /api/file?path=x&save"} {
		if !strings.Contains(calls, want) {
			t.Fatalf("device saw %q, want %s", calls, want)
		}
	}
	na.mu.Lock()
	if strings.Contains(strings.Join(na.calls, "\n"), "POST") {
		t.Fatal("the other device received a command")
	}
	na.mu.Unlock()
	// The download endpoints of a device stay read-only for peers and the relay.
	if c, _, _ := u.do("POST", "/api/devices/"+b.ID+"/svc/cloud/api/download?path=x", ""); c == 200 {
		t.Fatal("relay accepted POST")
	}
	// Offline: not replaced by another device.
	nb.stop()
	u.waitDevice(b.ID, isOffline)
	if c, _ := u.state(); c != 503 {
		t.Fatalf("chosen device offline: %d", c)
	}
	u.waitDevice(b.ID, current)
	// Removed: back to the default.
	if c, _, _ := u.do("POST", "/api/devices/"+b.ID+"/revoke", ""); c != 204 {
		t.Fatal(c)
	}
	if c, body := u.state(); c != 200 || body != "mac" {
		t.Fatalf("after revoke: %d %q", c, body)
	}
	// Service switched off: the list follows, nothing serves.
	na.on.Store(false)
	na.Emit("info")
	u.waitDevice(a.ID, func(d deviceRow) bool { return d.Online && len(d.Services) == 1 && !d.Downloader })
	if c, _ := u.state(); c != 503 {
		t.Fatalf("service off: %d", c)
	}
}

func TestDownloaderEvents(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.1.1.1")
	u.register("dl-events@example.com", "password123")
	a := u.registerDevice("Mac", "macos")
	n := f.downloadNode(a, "mac")
	u.waitDevice(a.ID, offers)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(f.server.URL, "http")+"/api/events", &websocket.DialOptions{HTTPClient: u.client, HTTPHeader: http.Header{"X-Test-IP": {u.ip}}})
	if err != nil {
		t.Fatalf("events: %v", err)
	}
	defer ws.CloseNow()
	got := make(chan string, 16)
	go func() {
		for {
			_, b, err := ws.Read(ctx)
			if err != nil {
				return
			}
			got <- string(b)
		}
	}()
	if first := <-got; first != "sync" {
		t.Fatalf("first event %q", first)
	}
	expect := func(event string, send func()) {
		t.Helper()
		tick := time.NewTicker(200 * time.Millisecond)
		defer tick.Stop()
		send()
		for {
			select {
			case line := <-got:
				// A backlog collapses into "sync".
				if line == event || line == "sync" {
					return
				}
			case <-tick.C:
				send()
			case <-ctx.Done():
				t.Fatalf("no %s event", event)
			}
		}
	}
	expect("state", func() { n.Emit("state") })
	n.on.Store(false)
	expect("devices", func() { n.Emit("info") })
}

// A paired 1.0.10-beta.3 Windows client keeps working until an account
// device offers downloads, and the account device then wins.
func TestDownloaderLegacyFallback(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.1.2.1")
	u.register("dl-legacy@example.com", "password123")
	secret := strings.Repeat("7", 64)
	challenge := fmt.Sprintf("%x", sha256.Sum256([]byte(secret)))
	if c, _, _ := u.do("POST", "/api/device/pair", `{"challenge":"`+challenge+`"}`); c != 204 {
		t.Fatal(c)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(f.server.URL, "http")+"/ws/agent", &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": {"Bearer " + secret}}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	go (&http2.Server{}).ServeConn(websocket.NetConn(ctx, conn, websocket.MessageBinary), &http2.ServeConnOpts{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/internal/events" {
			w.WriteHeader(200)
			w.(http.Flusher).Flush()
			<-r.Context().Done()
			return
		}
		io.WriteString(w, "legacy")
	})})
	wait := func(want string) {
		t.Helper()
		for {
			if c, body := u.state(); c == 200 && body == want {
				return
			}
			select {
			case <-ctx.Done():
				t.Fatalf("state never came from %s", want)
			case <-time.After(20 * time.Millisecond):
			}
		}
	}
	wait("legacy")
	// A beta.3 account device (files only) changes nothing.
	plain := u.registerDevice("Phone", "android")
	f.startNode(plain, "")
	u.waitOnline(plain.ID, true)
	wait("legacy")
	d := u.registerDevice("Mac", "macos")
	n := f.downloadNode(d, "mac")
	u.waitDevice(d.ID, offers)
	wait("mac")
	n.stop()
	wait("legacy")
}
