package plugins

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

var echoOnce struct {
	sync.Once
	body []byte
	err  error
}

// echoProgram builds testdata/echo for this platform.
func echoProgram(t *testing.T) []byte {
	t.Helper()
	if Target() == "" {
		t.Skip("no program target for this platform")
	}
	echoOnce.Do(func() {
		dir, err := os.MkdirTemp("", "echo")
		if err != nil {
			echoOnce.err = err
			return
		}
		defer os.RemoveAll(dir)
		out := filepath.Join(dir, "echo")
		if b, err := exec.Command("go", "build", "-o", out, "./testdata/echo").CombinedOutput(); err != nil {
			echoOnce.err = err
			t.Log(string(b))
			return
		}
		echoOnce.body, echoOnce.err = os.ReadFile(out)
	})
	if echoOnce.err != nil {
		t.Fatal(echoOnce.err)
	}
	return echoOnce.body
}

type rig struct {
	host *Host
	s    *signer
	rel  *releases
	body []byte
}

func newRig(t *testing.T) *rig {
	body := echoProgram(t)
	s := newSigner(t)
	trust(t, s.fp)
	rel := newReleases(t)
	h := &Host{Root: t.TempDir(), Client: rel.client(), Logf: t.Logf}
	t.Cleanup(h.Close)
	return &rig{host: h, s: s, rel: rel, body: body}
}

func (r *rig) plugin(t *testing.T, id string, services ...string) Installed {
	m := programManifest(id, r.body, services...)
	r.rel.files["/plugins/"+id+"/1.0.0/"+Target()] = r.body
	return Installed{Package: r.s.pack(t, m), Enabled: true}
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(15 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatalf("timed out waiting for %s", what)
}

func state(h *Host, id string) State {
	for _, s := range h.States() {
		if s.ID == id {
			return s
		}
	}
	return State{}
}

type echoed struct {
	Method, Path, Peer, Body, Legacy, Data string
	Size                                   int
	// HTTP_PROXY, HTTPS_PROXY, https_proxy, ALL_PROXY, NO_PROXY
	Proxies []string
}

func serve(t *testing.T, h http.Handler, method, path, body string, header map[string]string) (int, echoed) {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	for k, v := range header {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var e echoed
	json.Unmarshal(rec.Body.Bytes(), &e)
	return rec.Code, e
}

func TestHostRoutes(t *testing.T) {
	r := newRig(t)
	h := r.host
	h.Switch("https://a.example", []Installed{r.plugin(t, "org.example.echo", "echo")}, "/old/shares.json")
	waitFor(t, "running", func() bool { return state(h, "org.example.echo").State == "running" })
	if got := h.Services(); len(got) != 1 || got[0] != "echo" {
		t.Fatalf("services %v", got)
	}
	if h.Service("files") != nil {
		t.Fatal("undeclared service routed")
	}
	code, e := serve(t, h.Service("echo"), "PUT", "/svc/echo/v1/a.txt?offset=0", "hello", map[string]string{"X-AnyPath-Peer": "peer1"})
	if code != 200 || e.Method != "PUT" || e.Path != "/svc/echo/v1/a.txt" || e.Peer != "peer1" || e.Body != "hello" {
		t.Fatalf("%d %+v", code, e)
	}
	if e.Legacy != "/old/shares.json" || e.Data != h.DataDir("https://a.example", "org.example.echo") {
		t.Fatalf("environment %+v", e)
	}
	// The service handler only reaches /svc/<name>/ of the plugin.
	for _, p := range []string{"/local/shares", "/svc/echo/../../local/shares", "/svc/echo/a/../../../local/x", "/svc/echo//x", "/svc/echo/./x", "/svc/echoes/x"} {
		if code, _ := serve(t, h.Service("echo"), "GET", p, "", nil); code != 404 {
			t.Fatalf("%s through service: %d", p, code)
		}
	}
	resp, err := h.Local(t.Context(), "org.example.echo", "POST", "shares", nil, []byte("{}"))
	if err != nil {
		t.Fatal(err)
	}
	json.NewDecoder(resp.Body).Decode(&e)
	resp.Body.Close()
	if e.Path != "/local/shares" || e.Method != "POST" || e.Peer != "" {
		t.Fatalf("local %+v", e)
	}
	// The program rejects requests without its token.
	resp, err = http.Get("http://" + h.running(func(*proc) bool { return true }).address() + "/svc/echo/")
	if err != nil || resp.StatusCode != 403 {
		t.Fatalf("no token: %v %v", err, resp)
	}
	resp.Body.Close()
}

// A slow download is reported as such, not as a program that fails to start.
func TestHostDownloading(t *testing.T) {
	r := newRig(t)
	h := r.host
	hold := make(chan struct{})
	release := sync.OnceFunc(func() { close(hold) })
	t.Cleanup(release) // registered last, so a failure does not leave the download waiting
	r.rel.hold = hold
	var most atomic.Int64
	h.OnChange = func() {
		s := state(h, "org.example.echo")
		if s.State != "downloading" && (s.Received != 0 || s.Size != 0) {
			t.Errorf("progress while %s", s.State)
		}
		most.Store(max(most.Load(), s.Received))
	}
	h.Switch("https://a.example", []Installed{r.plugin(t, "org.example.echo", "echo")}, "")
	waitFor(t, "downloading", func() bool { return state(h, "org.example.echo").State == "downloading" })
	if _, err := h.Local(t.Context(), "org.example.echo", "GET", "x", nil, nil); err == nil || !strings.Contains(err.Error(), "下载") {
		t.Fatalf("local while downloading: %v", err)
	}
	if s := state(h, "org.example.echo"); s.Received != 0 || s.Size != int64(len(r.body)) {
		t.Fatalf("progress before the first byte: %+v", s)
	}
	release()
	waitFor(t, "running", func() bool { return state(h, "org.example.echo").State == "running" })
	if n := most.Load(); n == 0 || n > int64(len(r.body)) {
		t.Fatalf("reported %d of %d bytes", n, len(r.body))
	}
	// The program is on disk now: the next start does not report a download.
	h.Switch("https://a.example", nil, "")
	hits := r.rel.hits.Load()
	var seen sync.Map
	h.OnChange = func() { seen.Store(state(h, "org.example.echo").State, true) }
	h.Switch("https://a.example", []Installed{r.plugin(t, "org.example.echo", "echo")}, "")
	waitFor(t, "running again", func() bool { return state(h, "org.example.echo").State == "running" })
	if _, ok := seen.Load("downloading"); ok {
		t.Fatal("reported a download for an installed program")
	}
	if r.rel.hits.Load() != hits {
		t.Fatal("downloaded an installed program again")
	}
}

// A failed download is tried again; a program that does not match is not.
func TestHostDownloadRetry(t *testing.T) {
	r := newRig(t)
	h := r.host
	defer func(d time.Duration) { retryDelay = d }(retryDelay)
	retryDelay = 10 * time.Millisecond
	r.rel.fail.Store(2)
	h.Switch("https://a.example", []Installed{r.plugin(t, "org.example.echo", "echo")}, "")
	waitFor(t, "retrying", func() bool {
		s := state(h, "org.example.echo")
		return s.State == "downloading" && strings.Contains(s.Error, "HTTP 503")
	})
	waitFor(t, "running", func() bool { return state(h, "org.example.echo").State == "running" })

	bad := r.plugin(t, "org.example.bad", "bad")
	r.rel.files["/plugins/org.example.bad/1.0.0/"+Target()] = []byte("other")
	hits := r.rel.hits.Load()
	h.Switch("https://a.example", []Installed{bad}, "")
	waitFor(t, "failed", func() bool { return state(h, "org.example.bad").State == "failed" })
	time.Sleep(100 * time.Millisecond)
	if n := r.rel.hits.Load() - hits; n != 1 {
		t.Fatalf("mismatching program requested %d times", n)
	}
}

func TestHostCrash(t *testing.T) {
	r := newRig(t)
	h := r.host
	defer func(d time.Duration, n int) { retryDelay, failLimit = d, n }(retryDelay, failLimit)
	retryDelay, failLimit = 10*time.Millisecond, 3
	space := "https://a.example"
	h.Switch(space, []Installed{r.plugin(t, "org.example.echo", "echo")}, "")
	waitFor(t, "running", func() bool { return state(h, "org.example.echo").State == "running" })
	// One unexpected exit: restarted after the delay.
	h.Local(t.Context(), "org.example.echo", "GET", "exit", nil, nil)
	starts := filepath.Join(h.DataDir(space, "org.example.echo"), "starts")
	waitFor(t, "restart", func() bool {
		b, _ := os.ReadFile(starts)
		return len(b) == 2 && state(h, "org.example.echo").State == "running"
	})
	// Failing every time: stopped with an error after failLimit attempts.
	os.WriteFile(filepath.Join(h.DataDir(space, "org.example.echo"), "crash"), nil, 0600)
	h.Local(t.Context(), "org.example.echo", "GET", "exit", nil, nil)
	waitFor(t, "failed", func() bool { return state(h, "org.example.echo").State == "failed" })
	if s := state(h, "org.example.echo"); !strings.Contains(s.Error, "连续") || len(h.Services()) != 0 {
		t.Fatalf("%+v", s)
	}
}

func TestHostSwitch(t *testing.T) {
	r := newRig(t)
	h := r.host
	p := r.plugin(t, "org.example.echo", "echo")
	h.Switch("https://a.example", []Installed{p}, "")
	waitFor(t, "a", func() bool { return state(h, "org.example.echo").State == "running" })
	addr := h.running(func(*proc) bool { return true }).address()
	dataA := h.DataDir("https://a.example", "org.example.echo")
	os.WriteFile(filepath.Join(dataA, "kept"), []byte("1"), 0600)

	h.Switch("https://b.example", []Installed{p}, "")
	if _, err := http.Get("http://" + addr + "/"); err == nil {
		t.Fatal("plugin of the old space still running")
	}
	waitFor(t, "b", func() bool { return state(h, "org.example.echo").State == "running" })
	_, e := serve(t, h.Service("echo"), "GET", "/svc/echo/", "", nil)
	if e.Data != h.DataDir("https://b.example", "org.example.echo") || e.Data == dataA {
		t.Fatalf("data dir %q", e.Data)
	}

	h.Switch("https://a.example", []Installed{p}, "")
	waitFor(t, "a again", func() bool { return state(h, "org.example.echo").State == "running" })
	if b, _ := os.ReadFile(filepath.Join(dataA, "kept")); string(b) != "1" {
		t.Fatal("data of the space lost")
	}
	if b, _ := os.ReadFile(filepath.Join(dataA, "starts")); len(b) != 2 {
		t.Fatalf("starts %q", b)
	}

	// Disabled or removed plugins stop within the same space.
	p.Enabled = false
	h.Switch("https://a.example", []Installed{p}, "")
	if len(h.States()) != 0 || h.Service("echo") != nil {
		t.Fatalf("%+v", h.States())
	}
}

func TestHostServiceConflict(t *testing.T) {
	r := newRig(t)
	h := r.host
	h.Switch("https://a.example", []Installed{r.plugin(t, "org.example.one", "echo"), r.plugin(t, "org.example.two", "echo")}, "")
	waitFor(t, "one", func() bool { return state(h, "org.example.one").State == "running" })
	if s := state(h, "org.example.two"); s.State != "failed" || !strings.Contains(s.Error, "服务名冲突") {
		t.Fatalf("%+v", s)
	}
}

// 插件替换: the new plugin starts after the replaced one stopped and takes
// over its data directory, unless it already has one.
func TestHostReplaces(t *testing.T) {
	r := newRig(t)
	h := r.host
	space := "https://a.example"
	old := r.plugin(t, "org.example.fileservice", "echo")
	h.Switch(space, []Installed{old}, "")
	waitFor(t, "old", func() bool { return state(h, "org.example.fileservice").State == "running" })
	oldDir := h.DataDir(space, "org.example.fileservice")
	os.WriteFile(filepath.Join(oldDir, "shares.json"), []byte("[1]"), 0600)

	m := programManifest("org.example.files", r.body, "echo")
	m["replaces"] = []string{"org.example.fileservice"}
	m["permissions"] = []string{"services"}
	r.rel.files["/plugins/org.example.files/1.0.0/"+Target()] = r.body
	merged := Installed{Package: r.s.pack(t, m), Enabled: true}
	// The page may still list the replaced plugin for a moment: it is not
	// started and the shared service name is no conflict.
	h.Switch(space, []Installed{old, merged}, "")
	waitFor(t, "new", func() bool { return state(h, "org.example.files").State == "running" })
	if s := state(h, "org.example.fileservice"); s.ID != "" {
		t.Fatalf("replaced plugin still listed: %+v", s)
	}
	newDir := h.DataDir(space, "org.example.files")
	if b, _ := os.ReadFile(filepath.Join(newDir, "shares.json")); string(b) != "[1]" {
		t.Fatalf("data not handed over: %q", b)
	}
	if _, err := os.Stat(oldDir); err == nil {
		t.Fatal("old directory left behind")
	}

	// Another space where the new plugin already has data keeps both.
	other := "https://b.example"
	os.MkdirAll(h.DataDir(other, "org.example.fileservice"), 0700)
	os.WriteFile(filepath.Join(h.DataDir(other, "org.example.fileservice"), "shares.json"), []byte("[2]"), 0600)
	os.MkdirAll(h.DataDir(other, "org.example.files"), 0700)
	os.WriteFile(filepath.Join(h.DataDir(other, "org.example.files"), "shares.json"), []byte("[3]"), 0600)
	h.Switch(other, []Installed{merged}, "")
	waitFor(t, "b", func() bool { return state(h, "org.example.files").State == "running" })
	if b, _ := os.ReadFile(filepath.Join(h.DataDir(other, "org.example.files"), "shares.json")); string(b) != "[3]" {
		t.Fatalf("existing data overwritten: %q", b)
	}
	if b, _ := os.ReadFile(filepath.Join(h.DataDir(other, "org.example.fileservice"), "shares.json")); string(b) != "[2]" {
		t.Fatalf("replaced data lost: %q", b)
	}
}

// A plugin without a program for this device runs only its view elsewhere:
// the device program does not start or report it.
func TestHostNoProgram(t *testing.T) {
	r := newRig(t)
	h := r.host
	m := programManifest("org.example.view", r.body, "view")
	other := "linux-arm64"
	if Target() == other {
		other = "linux-x64"
	}
	m["programs"] = map[string]any{other: m["programs"].(map[string]any)[Target()]}
	m["platforms"] = []string{"android", "linux", "windows", "macos", "web"}
	h.Switch("https://a.example", []Installed{{Package: r.s.pack(t, m), Enabled: true}}, "")
	time.Sleep(100 * time.Millisecond)
	if s := h.States(); len(s) != 0 {
		t.Fatalf("%+v", s)
	}
}

// 插件单独选择代理: each plugin's program gets its own proxy environment, and
// changing one plugin's choice restarts only that one.
func TestHostNetwork(t *testing.T) {
	r := newRig(t)
	h := r.host
	for _, k := range []string{"HTTP_PROXY", "https_proxy", "NO_PROXY"} {
		t.Setenv(k, "")
	}
	// What the device program itself runs with, such as a systemd setting.
	t.Setenv("HTTPS_PROXY", "http://env.example:1")
	t.Setenv("ALL_PROXY", "socks5://env.example:2")
	const space, client, own = "https://a.example", "http://127.0.0.1:7890", "http://10.0.0.2:8080"
	one, two := r.plugin(t, "org.example.one", "one"), r.plugin(t, "org.example.two", "two")
	starts := func(id string) int {
		b, _ := os.ReadFile(filepath.Join(h.DataDir(space, id), "starts"))
		return len(b)
	}
	begun := 0
	// proxies switches plugin one to a choice and returns its environment.
	proxies := func(network string) []string {
		t.Helper()
		one.Network = network
		h.Switch(space, []Installed{one, two}, "")
		begun++
		waitFor(t, "restart", func() bool { return starts("org.example.one") == begun })
		waitFor(t, "running", func() bool {
			return state(h, "org.example.one").State == "running" && state(h, "org.example.two").State == "running"
		})
		_, e := serve(t, h.Service("one"), "GET", "/svc/one/x", "", nil)
		return e.Proxies
	}
	same := func(what string, got []string, want ...string) {
		t.Helper()
		if !slices.Equal(got, want) {
			t.Fatalf("%s: %q", what, got)
		}
	}
	const local = "localhost,127.0.0.1,::1"
	same("follow, client direct", proxies(""), "", "http://env.example:1", "", "socks5://env.example:2", "")
	same("own proxy", proxies(own), own, own, own, "", local)
	same("direct", proxies("direct"), "", "", "", "", "")
	if n := starts("org.example.two"); n != 1 {
		t.Fatalf("other plugin restarted: %d", n)
	}
	// The same choice again changes nothing.
	h.Switch(space, []Installed{one, two}, "")
	time.Sleep(100 * time.Millisecond)
	if n := starts("org.example.one"); n != begun {
		t.Fatalf("restarted without a change: %d", n)
	}
	// The client uses its proxy: plugins that follow it do too.
	h.Proxy = client
	same("follow, client proxied", proxies(""), client, client, client, "", local)
	same("direct, client proxied", proxies("direct"), "", "", "", "", "")

	// 没有代理地址: the plugin stops instead of connecting directly.
	for _, bad := range []string{"proxy", "socks5://127.0.0.1:1", "http://u:p@127.0.0.1:1"} {
		one.Network = bad
		h.Switch(space, []Installed{one, two}, "")
		s := state(h, "org.example.one")
		if s.State != "failed" || !strings.Contains(s.Error, "代理") {
			t.Fatalf("%s: %+v", bad, s)
		}
		if h.Service("one") != nil {
			t.Fatalf("%s: still running", bad)
		}
	}
	if n := starts("org.example.one"); n != begun {
		t.Fatalf("started without a proxy: %d", n)
	}
}

// peersOf reads the outbound address and credential a running plugin got.
func peersOf(t *testing.T, h *Host, id string) (string, string) {
	t.Helper()
	resp, err := h.Local(t.Context(), id, "GET", "peers", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var v struct{ Peers, Token string }
	json.NewDecoder(resp.Body).Decode(&v)
	return v.Peers, v.Token
}

// A plugin program reaches the services its manifest declares on other
// devices through the device proxy, never with the proxy token
// (openspec files-sync).
func TestHostOutbound(t *testing.T) {
	r := newRig(t)
	h := r.host
	device := strings.Repeat("a", 32)
	var mu sync.Mutex
	var asked []string
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		mu.Lock()
		asked = append(asked, req.Method+" "+req.URL.EscapedPath()+"?"+req.URL.RawQuery)
		mu.Unlock()
		if req.Header.Get("X-AnyPath-Token") != "node-token" {
			http.Error(w, "forbidden", 403)
			return
		}
		if strings.Contains(req.URL.Path, "/offline/") {
			http.Error(w, "设备未连接", 503)
			return
		}
		if strings.HasSuffix(req.URL.Path, "/slow") {
			time.Sleep(1500 * time.Millisecond)
		}
		w.Header().Set("X-AnyPath-Route", "direct")
		w.Write([]byte("from " + req.URL.Path))
	}))
	defer proxy.Close()
	var reason error
	h.Peers = func() (string, string, error) { return proxy.URL, "node-token", reason }
	h.Switch("https://a.example", []Installed{r.plugin(t, "org.example.echo", "echo")}, "")
	waitFor(t, "running", func() bool { return state(h, "org.example.echo").State == "running" })
	peers, token := peersOf(t, h, "org.example.echo")
	if !strings.HasPrefix(peers, "http://127.0.0.1:") || len(token) < 32 || token == "node-token" {
		t.Fatalf("peers %q token %q", peers, token)
	}
	call := func(path, tok string) (int, string, http.Header) {
		t.Helper()
		req, _ := http.NewRequest("GET", peers+path, nil)
		if tok != "" {
			req.Header.Set("X-AnyPath-Token", tok)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(b), resp.Header
	}
	count := func() int { mu.Lock(); defer mu.Unlock(); return len(asked) }

	// A declared service: forwarded with the proxy token, path and query kept.
	code, body, header := call("/d/"+device+"/echo/v1/%E8%A7%86%E9%A2%91/a%20b?tree", token)
	if code != 200 || body != "from /d/"+device+"/echo/v1/视频/a b" || header.Get("X-AnyPath-Route") != "direct" {
		t.Fatalf("declared: %d %q %v", code, body, header)
	}
	if asked[0] != "GET /d/"+device+"/echo/v1/%E8%A7%86%E9%A2%91/a%20b?tree" {
		t.Fatalf("asked %v", asked)
	}
	// A slow answer (a long poll) is not cut off.
	if code, _, _ := call("/d/"+device+"/echo/slow", token); code != 200 {
		t.Fatalf("slow: %d", code)
	}
	// The device is offline: the program learns it.
	if code, body, _ := call("/d/"+device+"/echo/offline/x", token); code != 503 || !strings.Contains(body, "设备未连接") {
		t.Fatalf("offline: %d %q", code, body)
	}
	before := count()
	for _, c := range []struct {
		path, token string
		code        int
	}{
		{"/d/" + device + "/files/v1/", token, 403},     // not declared
		{"/d/" + device + "/info", token, 403},          // reserved
		{"/d/" + device + "/echo/x", "", 401},           // no credential
		{"/d/" + device + "/echo/x", "node-token", 401}, // the proxy token is not one
		{"/d/" + device + "/echo/a/../../files/", token, 400},
		{"/d/" + device + "/echo//x", token, 400},
		{"/d/xyz/echo/x", token, 400},
		{"/svc/echo/x", token, 400},
	} {
		if code, body, _ := call(c.path, c.token); code != c.code {
			t.Fatalf("%s: %d %q, want %d", c.path, code, body, c.code)
		}
	}
	if count() != before {
		t.Fatalf("refused requests reached the proxy: %v", asked[before:])
	}
	// The space has no device network.
	reason = errors.New("此空间未启用设备组网")
	if code, body, _ := call("/d/"+device+"/echo/x", token); code != 503 || !strings.Contains(body, "未启用设备组网") {
		t.Fatalf("no mesh: %d %q", code, body)
	}
	reason = nil
	// A stopped program's credential stops working; a new run gets another.
	h.Switch("https://a.example", nil, "")
	if code, _, _ := call("/d/"+device+"/echo/x", token); code != 401 {
		t.Fatalf("stopped: %d", code)
	}
	h.Switch("https://a.example", []Installed{r.plugin(t, "org.example.echo", "echo")}, "")
	waitFor(t, "running again", func() bool { return state(h, "org.example.echo").State == "running" })
	if _, again := peersOf(t, h, "org.example.echo"); again == token || again == "" {
		t.Fatalf("token reused: %q", again)
	}
}
