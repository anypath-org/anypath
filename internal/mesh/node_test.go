package mesh

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"tailscale.com/net/netns"
	"tailscale.com/tstest/integration"
	"tailscale.com/tstest/integration/testcontrol"
	"tailscale.com/types/logger"
)

// fakeServer stands in for the account server: it answers mesh joins and
// relays /api/devices/{id}/svc/... to the matching node's services.
type fakeServer struct {
	*httptest.Server
	control string
	mu      sync.Mutex
	nodes   map[string]*Node // device id -> node
	creds   map[string]string
	relayed int
}

func newFakeServer(t *testing.T, control string) *fakeServer {
	f := &fakeServer{control: control, nodes: map[string]*Node{}, creds: map[string]string{}}
	f.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		f.mu.Lock()
		self := f.creds[key]
		f.mu.Unlock()
		if self == "" {
			http.Error(w, "unauthorized", 401)
			return
		}
		switch {
		case r.URL.Path == "/api/mesh/join":
			if f.control == "" {
				http.Error(w, "disabled", 503)
				return
			}
			json.NewEncoder(w).Encode(joinResponse{Control: f.control, Hostname: self})
		case strings.HasPrefix(r.URL.Path, "/api/devices/"):
			rest := strings.TrimPrefix(r.URL.Path, "/api/devices/")
			id, svc, _ := strings.Cut(rest, "/")
			f.mu.Lock()
			n := f.nodes[id]
			f.relayed++
			f.mu.Unlock()
			if n == nil {
				http.Error(w, "设备未连接", 503)
				return
			}
			r.URL.Path = "/" + svc
			n.services.ServeHTTP(w, r)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(f.Close)
	return f
}

func (f *fakeServer) node(t *testing.T, ctx context.Context, n int, share string) *Node {
	t.Helper()
	id := fmt.Sprintf("%032x", n)
	cred := fmt.Sprintf("apd_%064x", n)
	dir := t.TempDir()
	if err := SaveCredential(dir, Credential{ID: id, Credential: cred}); err != nil {
		t.Fatal(err)
	}
	if info, _ := os.Stat(filepath.Join(dir, credentialFile)); info.Mode().Perm() != 0600 {
		t.Fatalf("credential mode %v", info.Mode())
	}
	node, err := New(Config{Server: f.URL, Dir: dir, Logf: t.Logf})
	if err != nil {
		t.Fatal(err)
	}
	if share != "" {
		if err := node.Shares().Save([]Share{{"m", share}}); err != nil {
			t.Fatal(err)
		}
	}
	f.mu.Lock()
	f.nodes[id], f.creds[cred] = node, id
	f.mu.Unlock()
	go node.Run(ctx)
	return node
}

func fetch(t *testing.T, n *Node, path string, token bool, header ...string) (*http.Response, []byte) {
	t.Helper()
	st := n.Status()
	u := st.Proxy + path
	if token {
		u += "?t=" + st.Token
	}
	req, _ := http.NewRequest("GET", u, nil)
	for i := 0; i+1 < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	return resp, b
}

func TestProxyTokenAndServerFallback(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	share, _ := fixture(t)
	f := newFakeServer(t, "") // private network disabled on the server
	a := f.node(t, ctx, 1, share)
	b := f.node(t, ctx, 2, "")
	target := "/d/" + a.Status().ID + "/files/m/video.mp4"
	if resp, _ := fetch(t, b, target, false); resp.StatusCode != 403 {
		t.Fatalf("no token: status %d", resp.StatusCode)
	}
	resp, body := fetch(t, b, target, true, "Range", "bytes=1000-1009")
	if resp.StatusCode != 206 || len(body) != 10 || resp.Header.Get("X-AnyPath-Route") != "server" {
		t.Fatalf("status %d len %d route %q", resp.StatusCode, len(body), resp.Header.Get("X-AnyPath-Route"))
	}
	resp, _ = fetch(t, a, target, true)
	if resp.StatusCode != 200 || resp.Header.Get("X-AnyPath-Route") != "local" {
		t.Fatalf("self: status %d route %q", resp.StatusCode, resp.Header.Get("X-AnyPath-Route"))
	}
	deadline := time.Now().Add(5 * time.Second)
	for b.Status().Mesh != "disabled" && time.Now().Before(deadline) {
		time.Sleep(50 * time.Millisecond)
	}
	if b.Status().Mesh != "disabled" {
		t.Fatalf("mesh state %q", b.Status().Mesh)
	}
}

func TestRevokedCredential(t *testing.T) {
	f := newFakeServer(t, "")
	dir := t.TempDir()
	SaveCredential(dir, Credential{ID: strings.Repeat("a", 32), Credential: "apd_unknown"})
	n, err := New(Config{Server: f.URL, Dir: dir})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := n.Run(ctx); err != ErrRevoked {
		t.Fatalf("Run = %v, want ErrRevoked", err)
	}
}

func TestServerURL(t *testing.T) {
	for _, bad := range []string{"http://example.com", "ftp://x", "https://u:p@x", "https://x/path", "https://x?q"} {
		if _, err := serverURL(bad); err == nil {
			t.Errorf("accepted %s", bad)
		}
	}
	for _, bad := range []string{"http://example.com", "", "https://"} {
		if controlURL(bad) == nil {
			t.Errorf("control accepted %q", bad)
		}
	}
}

func startControl(t *testing.T, sameUser bool) string {
	netns.SetEnabled(false)
	t.Cleanup(func() { netns.SetEnabled(true) })
	derpMap := integration.RunDERPAndSTUN(t, logger.Discard, "127.0.0.1")
	control := &testcontrol.Server{DERPMap: derpMap, AllNodesSameUser: sameUser, Logf: logger.Discard}
	control.HTTPTestServer = httptest.NewUnstartedServer(control)
	control.HTTPTestServer.Start()
	t.Cleanup(control.HTTPTestServer.Close)
	return control.HTTPTestServer.URL
}

func waitMesh(t *testing.T, nodes ...*Node) {
	t.Helper()
	deadline := time.Now().Add(60 * time.Second)
	for _, n := range nodes {
		for n.Status().Mesh != "online" {
			if time.Now().After(deadline) {
				t.Fatalf("node %s mesh state %q", n.Status().ID, n.Status().Mesh)
			}
			time.Sleep(100 * time.Millisecond)
		}
	}
}

func TestMeshSameAccount(t *testing.T) {
	if testing.Short() {
		t.Skip("starts a private network")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	share, _ := fixture(t)
	f := newFakeServer(t, startControl(t, true))
	a := f.node(t, ctx, 1, share)
	b := f.node(t, ctx, 2, "")
	waitMesh(t, a, b)
	var resp *http.Response
	var body []byte
	deadline := time.Now().Add(30 * time.Second)
	for {
		resp, body = fetch(t, b, "/d/"+a.Status().ID+"/files/m/video.mp4", true, "Range", "bytes=1000-")
		if r := resp.Header.Get("X-AnyPath-Route"); r == "direct" || r == "relay" || r == "mesh" || time.Now().After(deadline) {
			break
		}
		time.Sleep(200 * time.Millisecond)
	}
	if resp.StatusCode != 206 || len(body) != 1000 || resp.Header.Get("X-AnyPath-Route") == "server" {
		t.Fatalf("status %d len %d route %q", resp.StatusCode, len(body), resp.Header.Get("X-AnyPath-Route"))
	}
	// Peers only read: a state-changing request never arrives over the network.
	dctx, dcancel := context.WithTimeout(ctx, 10*time.Second)
	conn, err := b.dialPeer(dctx, a.Status().ID)
	dcancel()
	if err != nil {
		t.Fatal(err)
	}
	fmt.Fprintf(conn, "POST /svc/info HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
	conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	raw, _ := io.ReadAll(conn)
	conn.Close()
	if !strings.HasPrefix(string(raw), "HTTP/1.1 405") {
		t.Fatalf("peer POST got %q", strings.SplitN(string(raw), "\r\n", 2)[0])
	}
	f.mu.Lock()
	relayed := f.relayed
	f.mu.Unlock()
	if relayed != 0 && resp.Header.Get("X-AnyPath-Route") != "server" {
		t.Logf("server relayed %d requests while the network came up", relayed)
	}
}

func TestMeshOtherAccount(t *testing.T) {
	if testing.Short() {
		t.Skip("starts a private network")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	share, _ := fixture(t)
	f := newFakeServer(t, startControl(t, false)) // every node is its own user
	a := f.node(t, ctx, 1, share)
	b := f.node(t, ctx, 2, "")
	waitMesh(t, a, b)
	// Reach a's service port directly over the network, bypassing the proxy.
	deadline := time.Now().Add(30 * time.Second)
	for {
		dctx, dcancel := context.WithTimeout(ctx, 5*time.Second)
		conn, err := b.dialPeer(dctx, a.Status().ID)
		dcancel()
		if err == nil {
			fmt.Fprintf(conn, "GET /svc/files/m/video.mp4 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")
			conn.SetReadDeadline(time.Now().Add(10 * time.Second))
			b, _ := io.ReadAll(conn)
			conn.Close()
			if !strings.HasPrefix(string(b), "HTTP/1.1 403") {
				t.Fatalf("other account got %q", strings.SplitN(string(b), "\r\n", 2)[0])
			}
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("dial: %v", err)
		}
		time.Sleep(200 * time.Millisecond)
	}
}

func TestExtraService(t *testing.T) {
	f := newFakeServer(t, "")
	dir := t.TempDir()
	id := strings.Repeat("c", 32)
	SaveCredential(dir, Credential{ID: id, Credential: "apd_c"})
	on := false
	n, err := New(Config{Server: f.URL, Dir: dir,
		Services: map[string]http.Handler{"cloud": http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			io.WriteString(w, r.Method+" "+r.URL.Path)
		})},
		Offered: func() []string {
			if on {
				return []string{"cloud"}
			}
			return nil
		}})
	if err != nil {
		t.Fatal(err)
	}
	f.mu.Lock()
	f.nodes[id], f.creds["apd_c"] = n, id
	f.mu.Unlock()
	call := func(method, path string) string {
		req, _ := http.NewRequest(method, f.URL+"/api/devices/"+id+path, nil)
		req.Header.Set("Authorization", "Bearer apd_c")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return strings.TrimSpace(string(b))
	}
	if got := call("POST", "/svc/cloud/api/download"); got != "POST /api/download" {
		t.Fatalf("service saw %q", got)
	}
	if got := call("GET", "/svc/info"); !strings.Contains(got, `["files"]`) {
		t.Fatalf("info %s", got)
	}
	on = true
	if got := call("GET", "/svc/info"); !strings.Contains(got, `["files","cloud"]`) {
		t.Fatalf("info %s", got)
	}
	// Emit never blocks, and repeated lines collapse.
	for i := 0; i < 10; i++ {
		n.Emit("info")
		n.Emit("state")
	}
	if len(n.info) != 1 || len(n.changed) != 1 {
		t.Fatalf("pending %d %d", len(n.info), len(n.changed))
	}
}
