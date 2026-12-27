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
			// The server names the requesting device; callers cannot.
			r.Header.Set(PeerHeader, self)
			n.services.ServeHTTP(w, r)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(f.Close)
	return f
}

// table publishes fixed services.
type table map[string]http.Handler

func (t table) Service(name string) http.Handler { return t[name] }
func (t table) Services() []string {
	var out []string
	for k := range t {
		out = append(out, k)
	}
	return out
}

var video = strings.Repeat("0123456789", 200)

// echo answers like a plugin service: GET /svc/echo/video serves 2000
// bytes with Range; anything else describes the request.
var echo = table{"echo": http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" && r.URL.Path == "/svc/echo/video" {
		http.ServeContent(w, r, "video", time.Time{}, strings.NewReader(video))
		return
	}
	b, err := io.ReadAll(r.Body)
	if err != nil {
		http.Error(w, err.Error(), 413)
		return
	}
	writeJSON(w, map[string]any{"method": r.Method, "path": r.URL.Path, "peer": r.Header.Get(PeerHeader), "size": len(b), "type": r.Header.Get("Content-Type")})
})}

type echoed struct {
	Method, Path, Peer, Type string
	Size                     int
}

func (f *fakeServer) node(t *testing.T, ctx context.Context, n int, services Services) *Node {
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
	node, err := New(Config{Server: f.URL, Dir: dir, Logf: t.Logf, Services: services})
	if err != nil {
		t.Fatal(err)
	}
	f.mu.Lock()
	f.nodes[id], f.creds[cred] = node, id
	f.mu.Unlock()
	go node.Run(ctx)
	return node
}

func fetch(t *testing.T, n *Node, path string, token bool, header ...string) (*http.Response, []byte) {
	return send(t, n, "GET", path, "", token, header...)
}

func send(t *testing.T, n *Node, method, path, body string, token bool, header ...string) (*http.Response, []byte) {
	t.Helper()
	st := n.Status()
	u := st.Proxy + path
	if token {
		u += "?t=" + st.Token
	}
	req, _ := http.NewRequest(method, u, strings.NewReader(body))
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
	f := newFakeServer(t, "") // private network disabled on the server
	a := f.node(t, ctx, 1, echo)
	b := f.node(t, ctx, 2, nil)
	target := "/d/" + a.Status().ID + "/echo/video"
	if resp, _ := fetch(t, b, target, false); resp.StatusCode != 403 {
		t.Fatalf("no token: status %d", resp.StatusCode)
	}
	resp, body := fetch(t, b, target, true, "Range", "bytes=1000-1009")
	if resp.StatusCode != 206 || string(body) != video[1000:1010] || resp.Header.Get("X-AnyPath-Route") != "server" {
		t.Fatalf("status %d len %d route %q", resp.StatusCode, len(body), resp.Header.Get("X-AnyPath-Route"))
	}
	// 经服务器转发上传: the body arrives whole with the sender's device ID,
	// whatever the caller claims.
	var e echoed
	resp, body = send(t, b, "PUT", "/d/"+a.Status().ID+"/echo/v1/a.txt", "hello", true, PeerHeader, "forged", "Content-Type", "text/plain")
	json.Unmarshal(body, &e)
	if resp.StatusCode != 200 || e.Method != "PUT" || e.Size != 5 || e.Peer != b.Status().ID || e.Path != "/svc/echo/v1/a.txt" || e.Type != "text/plain" {
		t.Fatalf("%d %s", resp.StatusCode, body)
	}
	resp, body = send(t, a, "DELETE", "/d/"+a.Status().ID+"/echo/x", "", true)
	json.Unmarshal(body, &e)
	if resp.StatusCode != 200 || resp.Header.Get("X-AnyPath-Route") != "local" || e.Peer != a.Status().ID || e.Method != "DELETE" {
		t.Fatalf("self: status %d route %q %s", resp.StatusCode, resp.Header.Get("X-AnyPath-Route"), body)
	}
	if resp, _ := send(t, b, "PATCH", target, "", true); resp.StatusCode != 405 {
		t.Fatalf("PATCH: %d", resp.StatusCode)
	}
	// Unknown services are 404; info lists the published ones.
	if resp, _ := fetch(t, b, "/d/"+a.Status().ID+"/files/", true); resp.StatusCode != 404 {
		t.Fatalf("missing service: %d", resp.StatusCode)
	}
	var info struct {
		ID       string
		Services []string
	}
	_, body = fetch(t, b, "/d/"+a.Status().ID+"/info", true)
	if json.Unmarshal(body, &info) != nil || info.ID != a.Status().ID || len(info.Services) != 1 || info.Services[0] != "echo" {
		t.Fatalf("info %s", body)
	}
	_, body = fetch(t, a, "/d/"+b.Status().ID+"/info", true)
	if json.Unmarshal(body, &info) != nil || len(info.Services) != 0 {
		t.Fatalf("info without services %s", body)
	}
	deadline := time.Now().Add(5 * time.Second)
	for b.Status().Mesh != "disabled" && time.Now().Before(deadline) {
		time.Sleep(50 * time.Millisecond)
	}
	if b.Status().Mesh != "disabled" {
		t.Fatalf("mesh state %q", b.Status().Mesh)
	}
}

func TestServiceBodyLimit(t *testing.T) {
	n := &Node{cfg: Config{Services: echo}}
	h := n.serviceMux()
	req := httptest.NewRequest("PUT", "/svc/echo/big", strings.NewReader("x"))
	req.ContentLength = MaxBody + 1
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 413 {
		t.Fatalf("declared size: %d", rec.Code)
	}
	req = httptest.NewRequest("PUT", "/svc/echo/big", io.LimitReader(zeros{}, MaxBody+1))
	req.ContentLength = -1
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 413 {
		t.Fatalf("streamed size: %d", rec.Code)
	}
	for _, path := range []string{"/svc/Echo/", "/svc/info/x", "/svc/../echo"} {
		rec = httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
		if rec.Code != 404 {
			t.Errorf("%s: %d", path, rec.Code)
		}
	}
}

type zeros struct{}

func (zeros) Read(b []byte) (int, error) {
	clear(b)
	return len(b), nil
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
	f := newFakeServer(t, startControl(t, true))
	a := f.node(t, ctx, 1, echo)
	b := f.node(t, ctx, 2, nil)
	waitMesh(t, a, b)
	var resp *http.Response
	var body []byte
	deadline := time.Now().Add(30 * time.Second)
	for {
		resp, body = fetch(t, b, "/d/"+a.Status().ID+"/echo/video", true, "Range", "bytes=1000-")
		if r := resp.Header.Get("X-AnyPath-Route"); r == "direct" || r == "relay" || r == "mesh" || time.Now().After(deadline) {
			break
		}
		time.Sleep(200 * time.Millisecond)
	}
	if resp.StatusCode != 206 || len(body) != 1000 || resp.Header.Get("X-AnyPath-Route") == "server" {
		t.Fatalf("status %d len %d route %q", resp.StatusCode, len(body), resp.Header.Get("X-AnyPath-Route"))
	}
	f.mu.Lock()
	relayed := f.relayed
	f.mu.Unlock()
	// 经组网上传: the body and the sender's device ID arrive over the network.
	var e echoed
	resp, body = send(t, b, "PUT", "/d/"+a.Status().ID+"/echo/v1/a.bin", strings.Repeat("x", 100000), true, PeerHeader, "forged")
	json.Unmarshal(body, &e)
	if resp.StatusCode != 200 || e.Size != 100000 || e.Peer != b.Status().ID || resp.Header.Get("X-AnyPath-Route") == "server" {
		t.Fatalf("upload %d %s route %q", resp.StatusCode, body, resp.Header.Get("X-AnyPath-Route"))
	}
	f.mu.Lock()
	if f.relayed != relayed {
		t.Errorf("upload went through the server")
	}
	f.mu.Unlock()
}

func TestMeshOtherAccount(t *testing.T) {
	if testing.Short() {
		t.Skip("starts a private network")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f := newFakeServer(t, startControl(t, false)) // every node is its own user
	a := f.node(t, ctx, 1, echo)
	b := f.node(t, ctx, 2, nil)
	waitMesh(t, a, b)
	// Reach a's service port directly over the network, bypassing the proxy.
	deadline := time.Now().Add(30 * time.Second)
	for {
		dctx, dcancel := context.WithTimeout(ctx, 5*time.Second)
		conn, err := b.dialPeer(dctx, a.Status().ID)
		dcancel()
		if err == nil {
			fmt.Fprintf(conn, "PUT /svc/echo/x HTTP/1.1\r\nHost: x\r\nContent-Length: 1\r\nConnection: close\r\n\r\nx")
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

// A play address reads one file, read-only, for a limited time
// (openspec remote-playback).
func TestPlayAddress(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f := newFakeServer(t, "")
	a := f.node(t, ctx, 1, echo)
	b := f.node(t, ctx, 2, nil)
	path := "/d/" + a.Status().ID + "/echo/video"
	now := time.Now().Unix()
	play := func(n *Node, method, signed, asked string, expiry int64, header ...string) *http.Response {
		t.Helper()
		u := fmt.Sprintf("%s%s?p=%d.%s", n.Status().Proxy, asked, expiry, PlaySignature(n.Status().Token, signed, expiry))
		req, _ := http.NewRequest(method, u, nil)
		for i := 0; i+1 < len(header); i += 2 {
			req.Header.Set(header[i], header[i+1])
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return resp
	}
	resp := play(b, "GET", path, path, now+3600, "Range", "bytes=1000-1009")
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 206 || string(body) != video[1000:1010] {
		t.Fatalf("play: %d %q", resp.StatusCode, body)
	}
	if resp := play(b, "HEAD", path, path, now+3600); resp.StatusCode != 200 {
		t.Fatalf("HEAD: %d", resp.StatusCode)
	}
	// Played on this device too.
	if resp := play(a, "GET", path, path, now+3600); resp.StatusCode != 200 || resp.Header.Get("X-AnyPath-Route") != "local" {
		t.Fatalf("self: %d", resp.StatusCode)
	}
	other := "/d/" + a.Status().ID + "/echo/other"
	for name, resp := range map[string]*http.Response{
		"another file":    play(b, "GET", path, other, now+3600),
		"another service": play(b, "GET", path, "/d/"+a.Status().ID+"/files/video", now+3600),
		"another device":  play(b, "GET", path, "/d/"+b.Status().ID+"/echo/video", now+3600),
		"write":           play(b, "PUT", path, path, now+3600),
		"delete":          play(b, "DELETE", path, path, now+3600),
		"expired":         play(b, "GET", path, path, now-1),
		"too long":        play(b, "GET", path, path, now+13*3600),
	} {
		if resp.StatusCode != 403 {
			t.Errorf("%s: %d", name, resp.StatusCode)
		}
	}
	// Signed with another process's token (after a restart).
	u := fmt.Sprintf("%s%s?p=%d.%s", b.Status().Proxy, path, now+3600, PlaySignature(a.Status().Token, path, now+3600))
	if resp, _ := http.Get(u); resp.StatusCode != 403 {
		t.Fatalf("other token: %d", resp.StatusCode)
	}
	// Extra query parameters are not covered by the signature.
	if resp, _ := http.Get(fmt.Sprintf("%s%s?p=%d.%s&upload", b.Status().Proxy, path, now+3600, PlaySignature(b.Status().Token, path, now+3600))); resp.StatusCode != 403 {
		t.Fatalf("extra query: %d", resp.StatusCode)
	}
	if resp, _ := http.Get(b.Status().Proxy + path + "?p=garbage"); resp.StatusCode != 403 {
		t.Fatalf("garbage: %d", resp.StatusCode)
	}
	// Non-ASCII names: the signature covers the decoded path.
	if PlaySignature("k", "/d/x/echo/视频 a.mp4", 1) == PlaySignature("k", "/d/x/echo/视频 b.mp4", 1) {
		t.Fatal("signature ignores the path")
	}
}

// A device that just joined labels a peer it can reach directly as direct
// from the first request, not relay while the direct path is being found.
func TestFirstRequestDirect(t *testing.T) {
	if testing.Short() {
		t.Skip("starts a private network")
	}
	for round := range 4 {
		ctx, cancel := context.WithCancel(context.Background())
		f := newFakeServer(t, startControl(t, true))
		a := f.node(t, ctx, 1, echo)
		b := f.node(t, ctx, 2, nil)
		waitMesh(t, a, b)
		resp, _ := fetch(t, b, "/d/"+a.Status().ID+"/info", true)
		if r := resp.Header.Values("X-AnyPath-Route"); len(r) != 1 || r[0] != "direct" {
			t.Fatalf("round %d: route %q", round, r)
		}
		cancel()
	}
}

func TestDiagnoseEndpoint(t *testing.T) {
	if testing.Short() {
		t.Skip("starts a private network")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f := newFakeServer(t, startControl(t, true))
	a := f.node(t, ctx, 1, echo)
	b := f.node(t, ctx, 2, nil)
	waitMesh(t, a, b)
	resp, body := fetch(t, b, "/net/"+a.Status().ID, true)
	var d Diagnosis
	if resp.StatusCode != 200 || json.Unmarshal(body, &d) != nil || d.Route != "direct" || d.Endpoint == "" || !d.Peer || d.Mesh != "online" {
		t.Fatalf("%d %s", resp.StatusCode, body)
	}
	// A device outside the network is reached through the server.
	resp, body = fetch(t, b, "/net/"+strings.Repeat("e", 32), true)
	if resp.StatusCode != 200 || json.Unmarshal(body, &d) != nil || d.Peer || d.Route != "server" {
		t.Fatalf("%d %s", resp.StatusCode, body)
	}
	resp, body = fetch(t, b, "/net/"+b.Status().ID, true)
	if resp.StatusCode != 200 || json.Unmarshal(body, &d) != nil || d.Route != "local" {
		t.Fatalf("self: %d %s", resp.StatusCode, body)
	}
	if resp, _ = fetch(t, b, "/net/"+a.Status().ID, false); resp.StatusCode != 403 {
		t.Fatalf("without token: %d", resp.StatusCode)
	}
	if resp, _ = fetch(t, b, "/net/x", true); resp.StatusCode != 404 {
		t.Fatalf("bad id: %d", resp.StatusCode)
	}
	if resp, _ = send(t, b, "POST", "/net/"+a.Status().ID, "", true); resp.StatusCode != 405 {
		t.Fatalf("POST: %d", resp.StatusCode)
	}
}

// Windows devices say whether their firewall lets the network in.
func TestInfoFirewall(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f := newFakeServer(t, "")
	a := f.node(t, ctx, 1, echo)
	b := f.node(t, ctx, 2, nil)
	defer func(old func() string) { firewallState = old }(firewallState)
	for _, want := range []string{"missing", "allowed", ""} {
		firewallState = func() string { return want }
		resp, body := fetch(t, b, "/d/"+a.Status().ID+"/info", true)
		var info map[string]any
		if resp.StatusCode != 200 || json.Unmarshal(body, &info) != nil {
			t.Fatalf("%d %s", resp.StatusCode, body)
		}
		got, has := info["firewall"]
		if (want == "" && has) || (want != "" && got != want) {
			t.Fatalf("want %q: %s", want, body)
		}
	}
}

// 端口转发 sends and receives over requests that stay open: what is written
// must arrive before a request or its answer ends.
func TestMeshStreaming(t *testing.T) {
	if testing.Short() {
		t.Skip("starts a private network")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f := newFakeServer(t, startControl(t, true))
	got := make(chan byte)
	a := f.node(t, ctx, 1, table{"echo": http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b := make([]byte, 1)
		if r.Method == "POST" {
			for {
				if _, err := io.ReadFull(r.Body, b); err != nil {
					close(got)
					return
				}
				got <- b[0]
			}
		}
		w.WriteHeader(200)
		http.NewResponseController(w).Flush()
		for c := range got {
			w.Write([]byte{c})
			http.NewResponseController(w).Flush()
		}
	})})
	b := f.node(t, ctx, 2, nil)
	waitMesh(t, a, b)
	st := b.Status()
	u := st.Proxy + "/d/" + a.Status().ID + "/echo/x?t=" + st.Token
	ctx, stop := context.WithTimeout(ctx, 20*time.Second)
	defer stop()
	down, _ := http.NewRequestWithContext(ctx, "GET", u, nil)
	in, out := io.Pipe()
	up, _ := http.NewRequestWithContext(ctx, "POST", u, in)
	done := make(chan error, 1)
	go func() {
		resp, err := http.DefaultClient.Do(up)
		if err == nil {
			resp.Body.Close()
		}
		done <- err
	}()
	resp, err := http.DefaultClient.Do(down)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if r := resp.Header.Get("X-AnyPath-Route"); r != "direct" {
		t.Fatalf("route %q", r)
	}
	for _, c := range []byte("abc") {
		out.Write([]byte{c})
		b := make([]byte, 1)
		if _, err := io.ReadFull(resp.Body, b); err != nil || b[0] != c {
			t.Fatalf("%q %v", b, err)
		}
	}
	out.Close()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}
