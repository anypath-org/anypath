package main

import (
	"bufio"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"anypath/internal/mesh"
	"anypath/internal/plugins"
)

// market serves a plugin registry and program files in place of
// plugins.anypath.org and releases.anypath.org.
type market struct {
	t     *testing.T
	key   *ecdsa.PrivateKey
	list  []plugins.Package
	files map[string][]byte
	srv   *httptest.Server
	swap  bool // brief entries follow whatever is at the address
}

var echo struct {
	sync.Once
	body []byte
}

func echoBody(t *testing.T) []byte {
	if plugins.Target() == "" {
		t.Skip("no program target for this platform")
	}
	echo.Do(func() {
		out := filepath.Join(t.TempDir(), "echo")
		if b, err := exec.Command("go", "build", "-o", out, "../../internal/plugins/testdata/echo").CombinedOutput(); err != nil {
			t.Fatalf("%v %s", err, b)
		}
		echo.body, _ = os.ReadFile(out)
	})
	return echo.body
}

func newMarket(t *testing.T) *market {
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	m := &market{t: t, key: k, files: map[string][]byte{}}
	der, _ := x509.MarshalPKIXPublicKey(&k.PublicKey)
	sum := sha256.Sum256(der)
	fp := hex.EncodeToString(sum[:])
	old := plugins.Trusted
	plugins.Trusted = func(f string) bool { return f == fp || old(f) }
	m.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/registry-v1.json" {
			if !briefMarket {
				json.NewEncoder(w).Encode(m.list)
				return
			}
			list := []any{}
			for i, p := range m.list {
				list = append(list, m.brief(i, p))
			}
			json.NewEncoder(w).Encode(list)
			return
		}
		b, ok := m.files[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		w.Write(b)
	}))
	u, _ := url.Parse(m.srv.URL)
	oldURL, oldClient := registryURL, pluginClient
	registryURL = m.srv.URL + "/registry-v1.json"
	pluginClient = &http.Client{Transport: rewrite(func(r *http.Request) (*http.Response, error) {
		r = r.Clone(r.Context())
		r.URL.Scheme, r.URL.Host = u.Scheme, u.Host
		return http.DefaultTransport.RoundTrip(r)
	})}
	t.Cleanup(func() {
		m.srv.Close()
		plugins.Trusted, registryURL, pluginClient = old, oldURL, oldClient
	})
	return m
}

type rewrite func(*http.Request) (*http.Response, error)

func (f rewrite) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// briefMarket has new markets list manifests and the address of each package
// instead of the packages (openspec plugin-index).
var briefMarket bool

// brief is the entry of a package, which becomes a file of its own.
func (m *market) brief(i int, p plugins.Package) map[string]any {
	v, err := plugins.Verify(p)
	if err != nil {
		m.t.Fatal(err)
	}
	raw, _ := base64.StdEncoding.DecodeString(p.Payload)
	var manifest map[string]any
	json.Unmarshal(raw, &manifest)
	delete(manifest, "html")
	b, _ := json.Marshal(p)
	path := fmt.Sprintf("/packages/%d.json", i)
	if m.files[path] == nil {
		m.files[path] = b
	}
	if m.swap {
		b = m.files[path]
	}
	sum := sha256.Sum256(b)
	return map[string]any{"manifest": manifest, "fingerprint": v.Fingerprint, "url": path[1:], "size": len(b), "sha256": hex.EncodeToString(sum[:])}
}

// 只含简介的目录
func TestBriefMarket(t *testing.T) {
	briefMarket = true
	defer func() { briefMarket = false }()
	t.Run("commands", TestPluginCommands)
	t.Run("update", TestPluginUpdate)
	t.Run("auto", TestPluginAutoUpdate)
	t.Run("replaces", TestPluginReplaces)

	m := newMarket(t)
	loginDir(t, "https://space.example")
	m.publish("org.example.echo", "1.0.0", "echo")
	if _, err := plugin(t, "", "install", "-y", "org.example.echo"); err != nil {
		t.Fatal(err)
	}
	refused := func(what string) {
		t.Helper()
		if out, err := plugin(t, "", "install", "-y", "org.example.new"); err == nil || !strings.Contains(err.Error(), what) {
			t.Fatalf("%v %s", err, out)
		}
	}
	other, _ := json.Marshal(m.list[0])
	m.publish("org.example.new", "1.0.0", "new")
	m.files["/packages/1.json"] = []byte("{}")
	refused("不符")
	// Another package of the same publisher in its place, with its own hash.
	m.files["/packages/1.json"] = other
	m.swap = true
	refused("不符")
	m.swap = false
	delete(m.files, "/packages/1.json")
	if _, err := plugin(t, "", "install", "-y", "org.example.new"); err != nil {
		t.Fatal(err)
	}
}

// publish signs a native plugin running the echo program and lists it.
func (m *market) publish(id, version string, services ...string) plugins.Package {
	return m.publishWith(id, version, nil, services...)
}

// publishWith adds manifest fields such as replaces.
func (m *market) publishWith(id, version string, extra map[string]any, services ...string) plugins.Package {
	body := echoBody(m.t)
	sum := sha256.Sum256(body)
	path := "/plugins/" + id + "/" + version + "/" + plugins.Target()
	m.files[path] = body
	manifest := map[string]any{
		"apiVersion": 1, "view": "native", "id": id, "name": "回声", "version": version,
		"description": "测试", "permissions": []string{}, "html": "<!doctype html><html><head></head><body></body></html>",
		"services": services,
		"programs": map[string]any{plugins.Target(): map[string]any{"url": "https://releases.anypath.org" + path, "size": len(body), "sha256": hex.EncodeToString(sum[:])}},
	}
	for k, v := range extra {
		manifest[k] = v
	}
	payload, _ := json.Marshal(manifest)
	d := sha256.Sum256(payload)
	r, s, _ := ecdsa.Sign(rand.Reader, m.key, d[:])
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	der, _ := x509.MarshalPKIXPublicKey(&m.key.PublicKey)
	p := plugins.Package{Publisher: base64.StdEncoding.EncodeToString(der), Payload: base64.StdEncoding.EncodeToString(payload), Signature: base64.StdEncoding.EncodeToString(sig)}
	m.list = append(m.list, p)
	return p
}

func loginDir(t *testing.T, server string) string {
	dir := t.TempDir()
	if err := mesh.SaveCredential(dir, mesh.Credential{ID: testID, Credential: "apd_" + strings.Repeat("f", 64), Server: server}); err != nil {
		t.Fatal(err)
	}
	t.Setenv("ANYPATH_DEVICE_DIR", dir)
	return dir
}

func plugin(t *testing.T, stdin string, args ...string) (string, error) {
	var out, errs strings.Builder
	err := cmdPlugin(args, strings.NewReader(stdin), &out, &errs)
	return out.String() + errs.String(), err
}

// 服务器安装插件
func TestPluginCommands(t *testing.T) {
	m := newMarket(t)
	m.publish("org.example.echo", "1.0.0", "echo")
	m.publish("org.example.echo", "1.1.0", "echo")
	m.publish("org.example.other", "1.0.0", "echo")
	if _, err := plugin(t, "", "list"); err == nil {
		t.Fatal("not logged in accepted")
	}
	dir := loginDir(t, "https://space.example")

	if out, err := plugin(t, "n\n", "install", "org.example.echo"); err == nil || !strings.Contains(out, "全部文件") {
		t.Fatalf("installed without confirmation: %v %s", err, out)
	}
	out, err := plugin(t, "y\n", "install", "org.example.echo")
	if err != nil || !strings.Contains(out, "1.1.0") {
		t.Fatalf("install: %v %s", err, out)
	}
	if out, _ := plugin(t, "", "list"); !strings.Contains(out, "org.example.echo\t1.1.0") {
		t.Fatalf("list %s", out)
	}
	if _, err := plugin(t, "", "install", "-y", "org.example.echo"); err == nil {
		t.Fatal("same version installed again")
	}
	// 服务名冲突
	if out, err := plugin(t, "", "install", "-y", "org.example.other"); err == nil || !strings.Contains(err.Error(), "服务名冲突") {
		t.Fatalf("conflict: %v %s", err, out)
	}
	// 程序被篡改
	m.publish("org.example.bad", "1.0.0", "bad")
	for path := range m.files {
		if strings.Contains(path, "org.example.bad") {
			m.files[path] = []byte("tampered")
		}
	}
	if _, err := plugin(t, "", "install", "-y", "org.example.bad"); err == nil {
		t.Fatal("tampered program installed")
	}
	if _, err := os.Stat(filepath.Join(dir, "plugins", "programs", "org.example.bad")); err == nil {
		if entries, _ := os.ReadDir(filepath.Join(dir, "plugins", "programs", "org.example.bad", "1.0.0")); len(entries) != 0 {
			t.Fatal("tampered program saved")
		}
	}
	// A signed package file works the same.
	file := filepath.Join(t.TempDir(), "p.json")
	b, _ := json.Marshal(m.publish("org.example.file", "1.0.0", "file"))
	os.WriteFile(file, b, 0600)
	if _, err := plugin(t, "", "install", "-y", file); err != nil {
		t.Fatal(err)
	}

	out, err = plugin(t, "", "exec", "org.example.echo", "share", "list")
	if err != nil || !strings.Contains(out, "exec [share list]") || !strings.Contains(out, plugins.SpaceKey("https://space.example")) {
		t.Fatalf("exec: %v %s", err, out)
	}

	// anypath-agent run starts what is installed and follows changes.
	h := &plugins.Host{Root: pluginRoot(dir), Client: pluginClient}
	defer h.Close()
	defer func(d time.Duration) { watchEvery = d }(watchEvery)
	watchEvery = 20 * time.Millisecond
	ctx, cancel := t.Context(), func() {}
	defer cancel()
	go watchInstalled(ctx, dir, "https://space.example", h, t.Logf)
	waitUntil(t, "running", func() bool { return len(h.Services()) == 2 })

	if out, err := plugin(t, "", "remove", "org.example.file"); err != nil || !strings.Contains(out, "数据保留") {
		t.Fatalf("remove: %v %s", err, out)
	}
	if _, err := os.Stat(filepath.Join(dir, "plugins", "programs", "org.example.file")); err == nil {
		t.Fatal("program kept")
	}
	waitUntil(t, "stopped", func() bool { return len(h.Services()) == 1 })
	if _, err := os.Stat(h.DataDir("https://space.example", "org.example.file")); err != nil {
		t.Fatal("data removed")
	}
}

func waitUntil(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(15 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatalf("timed out waiting for %s", what)
}

type hostConn struct {
	t     *testing.T
	in    io.WriteCloser
	seq   int64
	mu    sync.Mutex
	reply map[int64]chan map[string]json.RawMessage
	node  chan mesh.Report
	plug  chan []plugins.State
	done  chan error
}

func startHost(t *testing.T, root string, flags ...string) *hostConn {
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	c := &hostConn{t: t, in: inW, reply: map[int64]chan map[string]json.RawMessage{}, node: make(chan mesh.Report, 16), plug: make(chan []plugins.State, 64), done: make(chan error, 1)}
	go func() { c.done <- cmdHost(append([]string{"-root", root}, flags...), inR, outW); outW.Close() }()
	go func() {
		lines := bufio.NewScanner(outR)
		lines.Buffer(nil, 1<<20)
		for lines.Scan() {
			var m map[string]json.RawMessage
			json.Unmarshal(lines.Bytes(), &m)
			var seq int64
			if json.Unmarshal(m["seq"], &seq) == nil && seq > 0 {
				c.mu.Lock()
				ch := c.reply[seq]
				c.mu.Unlock()
				ch <- m
				continue
			}
			switch string(m["event"]) {
			case `"node"`:
				var r mesh.Report
				json.Unmarshal(m["report"], &r)
				c.node <- r
			case `"plugins"`:
				var s []plugins.State
				json.Unmarshal(m["plugins"], &s)
				select {
				case c.plug <- s:
				default:
				}
			}
		}
	}()
	t.Cleanup(func() { inW.Close() })
	return c
}

func (c *hostConn) call(op string, fields map[string]any) (json.RawMessage, string) {
	c.t.Helper()
	c.mu.Lock()
	c.seq++
	seq := c.seq
	ch := make(chan map[string]json.RawMessage, 1)
	c.reply[seq] = ch
	c.mu.Unlock()
	req := map[string]any{"seq": seq, "op": op}
	for k, v := range fields {
		req[k] = v
	}
	b, _ := json.Marshal(req)
	c.in.Write(append(b, '\n'))
	select {
	case m := <-ch:
		var e string
		json.Unmarshal(m["error"], &e)
		return m["value"], e
	case <-time.After(30 * time.Second):
		c.t.Fatalf("no reply to %s", op)
	}
	return nil, ""
}

func (c *hostConn) running(id string) bool {
	v, _ := c.call("plugins", nil)
	var list []plugins.State
	json.Unmarshal(v, &list)
	for _, s := range list {
		if s.ID == id && s.State == "running" {
			return true
		}
	}
	return false
}

func TestHostProtocol(t *testing.T) {
	m := newMarket(t)
	p := m.publish("org.example.echo", "1.0.0", "echo")
	srv := fakeAccounts(t)
	root, dir := t.TempDir(), t.TempDir()
	c := startHost(t, root)
	if _, e := c.call("bogus", nil); e == "" {
		t.Fatal("unknown request accepted")
	}
	// Plugins run before and without the device.
	c.call("space", map[string]any{"space": srv.URL, "legacy": filepath.Join(dir, "shares.json"), "plugins": []plugins.Installed{{Package: p, Enabled: true}}})
	waitUntil(t, "plugin", func() bool { return c.running("org.example.echo") })
	v, e := c.call("local", map[string]any{"id": "org.example.echo", "method": "PUT", "path": "shares", "type": "application/json", "body": `[]`, "language": "en"})
	var local struct {
		Status int
		Body   string
	}
	json.Unmarshal(v, &local)
	if e != "" || local.Status != 200 || !strings.Contains(local.Body, `"path":"/local/shares"`) || !strings.Contains(local.Body, `"method":"PUT"`) || !strings.Contains(local.Body, `"language":"en"`) {
		t.Fatalf("local %s %s", v, e)
	}
	// A slow answer of a plugin holds nothing else up.
	slow := make(chan struct{})
	go func() {
		c.call("local", map[string]any{"id": "org.example.echo", "path": "slow"})
		close(slow)
	}()
	time.Sleep(100 * time.Millisecond)
	if _, e := c.call("local", map[string]any{"id": "org.example.echo", "path": "x"}); e != "" {
		t.Fatal(e)
	}
	select {
	case <-slow:
		t.Fatal("answered in order")
	default:
	}
	<-slow
	// No stored credential: no device.
	if v, e := c.call("start", map[string]any{"server": srv.URL, "dir": dir, "publish": true}); string(v) != "null" || e != "" {
		t.Fatalf("start without credential %s %s", v, e)
	}
	cred := map[string]string{"id": testID, "credential": "apd_" + strings.Repeat("f", 64)}

	// 未启用组网的空间: the device runs, the plugin runs, nothing is published.
	v, _ = c.call("start", map[string]any{"server": srv.URL, "dir": dir, "credential": cred, "publish": false})
	var r mesh.Report
	json.Unmarshal(v, &r)
	if r.Status == nil || r.Status.ID != testID {
		t.Fatalf("start %s", v)
	}
	get := func(path string) (int, string) {
		resp, err := http.Get(r.Status.Proxy + "/d/" + testID + path + "?t=" + r.Status.Token)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		return resp.StatusCode, string(b)
	}
	if code, body := get("/echo/x"); code != 404 {
		t.Fatalf("published without a device network: %d %s", code, body)
	}
	if _, body := get("/info"); !strings.Contains(body, `"services":[]`) {
		t.Fatalf("info %s", body)
	}

	// With a device network the plugin's service is published; the local
	// interface is not reachable as a service.
	v, _ = c.call("start", map[string]any{"server": srv.URL, "dir": dir, "credential": cred, "publish": true})
	json.Unmarshal(v, &r)
	if code, body := get("/echo/v1/a"); code != 200 || !strings.Contains(body, `"peer":"`+testID+`"`) || !strings.Contains(body, `"path":"/svc/echo/v1/a"`) {
		t.Fatalf("service %d %s", code, body)
	}
	if _, body := get("/info"); !strings.Contains(body, `"services":["echo"]`) {
		t.Fatalf("info %s", body)
	}
	// 远程访问本机接口
	for _, path := range []string{"/echo/../../local/shares", "/local/shares", "/echo/%2e%2e/%2e%2e/local/shares"} {
		if code, body := get(path); code == 200 && strings.Contains(body, "/local/") {
			t.Fatalf("%s reached the local interface: %s", path, body)
		}
	}
	// The same space again returns the running device.
	v2, _ := c.call("start", map[string]any{"server": srv.URL, "dir": dir, "publish": true})
	var r2 mesh.Report
	json.Unmarshal(v2, &r2)
	if r2.Status == nil || r2.Status.Token != r.Status.Token {
		t.Fatalf("restarted %s", v2)
	}
	// 切换空间: the device stops with the old space's plugins.
	c.call("space", map[string]any{"space": "https://other.example", "plugins": []plugins.Installed{}})
	if v, _ := c.call("status", nil); string(v) != "null" {
		t.Fatalf("device kept after switching %s", v)
	}
	if c.running("org.example.echo") {
		t.Fatal("plugin kept after switching")
	}
	if _, e := c.call("local", map[string]any{"id": "org.example.echo", "path": "x"}); e == "" {
		t.Fatal("stopped plugin answered")
	}
	c.in.Close()
	select {
	case <-c.done:
	case <-time.After(15 * time.Second):
		t.Fatal("host did not exit when stdin closed")
	}
}

func TestProxied(t *testing.T) {
	base := &http.Client{Timeout: time.Minute}
	if c, err := proxied(base, ""); err != nil || c != base {
		t.Fatal("no proxy changes the client")
	}
	for _, bad := range []string{"127.0.0.1:7890", "https://127.0.0.1:7890", "http://u:p@127.0.0.1:7890", "http://127.0.0.1:7890/x", "http://"} {
		if _, err := proxied(base, bad); err == nil {
			t.Fatalf("accepted %q", bad)
		}
	}
	c, err := proxied(base, "http://127.0.0.1:7890")
	if err != nil || c.Timeout != time.Minute {
		t.Fatal(err)
	}
	req, _ := http.NewRequest("GET", "https://releases.anypath.org/plugins/x", nil)
	u, err := c.Transport.(*http.Transport).Proxy(req)
	if err != nil || u == nil || u.Host != "127.0.0.1:7890" {
		t.Fatalf("proxy %v %v", u, err)
	}
}

// 服务器上的插件替换: installing the merged plugin removes the one it
// replaces instead of reporting a service conflict.
func TestPluginReplaces(t *testing.T) {
	m := newMarket(t)
	m.publish("org.example.fileservice", "1.0.0", "files")
	m.publishWith("org.example.files", "2.0.0", map[string]any{
		"replaces":    []string{"org.example.fileservice"},
		"permissions": []string{"services"},
	}, "files")
	loginDir(t, "https://space.example")
	if _, err := plugin(t, "", "install", "-y", "org.example.fileservice"); err != nil {
		t.Fatal(err)
	}
	out, err := plugin(t, "", "install", "-y", "org.example.files")
	if err != nil || !strings.Contains(out, "取代") {
		t.Fatalf("install: %v %s", err, out)
	}
	if out, _ := plugin(t, "", "list"); strings.Contains(out, "org.example.fileservice") || !strings.Contains(out, "org.example.files\t2.0.0") {
		t.Fatalf("list %s", out)
	}
}

// 服务器上单独选择代理
func TestPluginNetwork(t *testing.T) {
	m := newMarket(t)
	m.publishWith("org.example.net", "1.0.0", map[string]any{"network": true}, "net")
	m.publish("org.example.quiet", "1.0.0", "quiet")
	dir := loginDir(t, "https://space.example")
	t.Setenv("HTTPS_PROXY", "")
	for _, id := range []string{"org.example.net", "org.example.quiet"} {
		if _, err := plugin(t, "", "install", "-y", id); err != nil {
			t.Fatal(err)
		}
	}
	const own = "http://127.0.0.1:7890"
	h := &plugins.Host{Root: pluginRoot(dir), Client: pluginClient}
	defer h.Close()
	defer func(d time.Duration) { watchEvery = d }(watchEvery)
	watchEvery = 20 * time.Millisecond
	go watchInstalled(t.Context(), dir, "https://space.example", h, t.Logf)
	proxied := func() string {
		resp, err := h.Local(t.Context(), "org.example.net", "GET", "x", nil, nil)
		if err != nil {
			return "-"
		}
		defer resp.Body.Close()
		var e struct{ Proxies []string }
		json.NewDecoder(resp.Body).Decode(&e)
		return e.Proxies[1]
	}
	waitUntil(t, "running", func() bool { return proxied() == "" })
	out, err := plugin(t, "", "network", "org.example.net", "127.0.0.1:7890/")
	if err != nil || !strings.Contains(out, own) {
		t.Fatalf("%v %s", err, out)
	}
	waitUntil(t, "proxied", func() bool { return proxied() == own })
	// 地址无效时不改变原设置
	for _, bad := range []string{"https://127.0.0.1:1", "http://u:p@h:1", "h:1/x", "proxy", "h", "h:0"} {
		if _, err := plugin(t, "", "network", "org.example.net", bad); err == nil {
			t.Fatalf("accepted %s", bad)
		}
	}
	if out, _ := plugin(t, "", "list"); !strings.Contains(out, own) {
		t.Fatalf("list %s", out)
	}
	if out, err := plugin(t, "", "exec", "org.example.net", "x"); err != nil || !strings.Contains(out, "proxy="+own) {
		t.Fatalf("exec %v %s", err, out)
	}
	// An update keeps the choice.
	m.publishWith("org.example.net", "1.1.0", map[string]any{"network": true}, "net")
	if _, err := plugin(t, "", "install", "-y", "org.example.net"); err != nil {
		t.Fatal(err)
	}
	if out, _ := plugin(t, "", "list"); !strings.Contains(out, "1.1.0") || !strings.Contains(out, own) {
		t.Fatalf("list %s", out)
	}
	if _, err := plugin(t, "", "network", "org.example.net", "follow"); err != nil {
		t.Fatal(err)
	}
	waitUntil(t, "follow", func() bool { return proxied() == "" })
	// 不联网的插件
	if _, err := plugin(t, "", "network", "org.example.quiet", "direct"); err == nil {
		t.Fatal("accepted for a plugin that does not use the internet")
	}
}

// The client's proxy reaches plugins that follow it.
func TestHostProxy(t *testing.T) {
	m := newMarket(t)
	p := m.publish("org.example.echo", "1.0.0", "echo")
	root := t.TempDir()
	// Already downloaded, so the proxy is never contacted.
	v, err := plugins.Verify(p)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := plugins.Fetch(t.Context(), pluginClient, root, v); err != nil {
		t.Fatal(err)
	}
	c := startHost(t, root, "-proxy", "http://127.0.0.1:1")
	c.call("space", map[string]any{"space": "https://a.example", "plugins": []plugins.Installed{{Package: p, Enabled: true}}})
	waitUntil(t, "plugin", func() bool { return c.running("org.example.echo") })
	out, e := c.call("local", map[string]any{"id": "org.example.echo", "path": "x"})
	if e != "" || !strings.Contains(string(out), `http://127.0.0.1:1`) {
		t.Fatalf("%s %s", out, e)
	}
}

// otherPublisher signs what follows with another trusted key until restored.
func (m *market) otherPublisher() (restore func()) {
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	der, _ := x509.MarshalPKIXPublicKey(&k.PublicKey)
	sum := sha256.Sum256(der)
	fp := hex.EncodeToString(sum[:])
	old := plugins.Trusted
	plugins.Trusted = func(f string) bool { return f == fp || old(f) }
	own := m.key
	m.key = k
	return func() { m.key = own }
}

func installedVersions(t *testing.T, dir string) map[string]string {
	t.Helper()
	list, err := loadInstalled(dir)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]string{}
	for _, item := range list {
		v, err := plugins.Verify(item.Package)
		if err != nil {
			t.Fatal(err)
		}
		out[v.Manifest.ID] = v.Manifest.Version
	}
	return out
}

// 手动更新、已是最新、需要确认的更新、其他发布者的同名插件
func TestPluginUpdate(t *testing.T) {
	m := newMarket(t)
	m.publish("org.example.echo", "1.0.0", "echo")
	m.publish("org.example.perm", "1.0.0", "perm")
	dir := loginDir(t, "https://space.example")
	for _, id := range []string{"org.example.echo", "org.example.perm"} {
		if out, err := plugin(t, "", "install", "-y", id); err != nil {
			t.Fatal(out, err)
		}
	}
	// A package installed from a file that the market does not list.
	file := filepath.Join(t.TempDir(), "p.json")
	b, _ := json.Marshal(m.publish("org.example.file", "1.0.0", "file"))
	m.list = m.list[:len(m.list)-1]
	os.WriteFile(file, b, 0600)
	if out, err := plugin(t, "", "install", "-y", file); err != nil {
		t.Fatal(out, err)
	}
	out, err := plugin(t, "", "update")
	if err != nil || strings.Count(out, "已是最新") != 2 || !strings.Contains(out, "市场中没有") {
		t.Fatalf("up to date: %v %s", err, out)
	}

	m.publish("org.example.echo", "1.1.0", "echo")
	m.publishWith("org.example.perm", "1.1.0", map[string]any{"permissions": []string{"services"}}, "perm")
	restore := m.otherPublisher()
	m.publish("org.example.echo", "9.0.0", "echo")
	restore()
	out, err = plugin(t, "n\n", "update")
	if err != nil || !strings.Contains(out, "services") {
		t.Fatalf("update: %v %s", err, out)
	}
	if v := installedVersions(t, dir); v["org.example.echo"] != "1.1.0" || v["org.example.perm"] != "1.0.0" || v["org.example.file"] != "1.0.0" {
		t.Fatalf("versions %v\n%s", v, out)
	}
	programs := filepath.Join(dir, "plugins", "programs", "org.example.echo")
	if _, err := os.Stat(filepath.Join(programs, "1.0.0")); err == nil {
		t.Fatal("old program kept")
	}
	if _, err := os.Stat(filepath.Join(programs, "1.1.0")); err != nil {
		t.Fatal("new program missing")
	}
	if out, err := plugin(t, "", "update", "-y", "org.example.perm"); err != nil || installedVersions(t, dir)["org.example.perm"] != "1.1.0" {
		t.Fatalf("confirmed update: %v %s", err, out)
	}
	if _, err := plugin(t, "", "update", "org.example.missing"); err == nil {
		t.Fatal("update of a plugin that is not installed")
	}
}

// 自动更新
func TestPluginAutoUpdate(t *testing.T) {
	m := newMarket(t)
	m.publish("org.example.echo", "1.0.0", "echo")
	m.publish("org.example.perm", "1.0.0", "perm")
	dir := loginDir(t, "https://space.example")
	for _, id := range []string{"org.example.echo", "org.example.perm"} {
		if out, err := plugin(t, "", "install", "-y", id); err != nil {
			t.Fatal(out, err)
		}
	}
	if out, _ := plugin(t, "", "list"); !strings.Contains(out, "自动更新：关闭") {
		t.Fatalf("list %s", out)
	}
	m.publish("org.example.echo", "1.1.0", "echo")
	m.publishWith("org.example.perm", "1.1.0", map[string]any{"network": true}, "perm")
	var mu sync.Mutex
	var logs []string
	logf := func(f string, a ...any) { mu.Lock(); logs = append(logs, fmt.Sprintf(f, a...)); mu.Unlock() }
	updateRound(t.Context(), dir, logf)
	if v := installedVersions(t, dir); v["org.example.echo"] != "1.0.0" {
		t.Fatal("updated while switched off")
	}
	if out, err := plugin(t, "", "auto", "on"); err != nil || !strings.Contains(out, "已开启") {
		t.Fatalf("auto on: %v %s", err, out)
	}
	if out, _ := plugin(t, "", "auto"); !strings.Contains(out, "开启") {
		t.Fatalf("auto: %s", out)
	}
	if out, _ := plugin(t, "", "list"); !strings.Contains(out, "自动更新：开启") {
		t.Fatalf("list %s", out)
	}
	defer func(a, b time.Duration) { autoFirst, autoEvery = a, b }(autoFirst, autoEvery)
	autoFirst, autoEvery = 10*time.Millisecond, time.Hour
	go autoUpdates(t.Context(), dir, logf)
	waitUntil(t, "auto update", func() bool { return installedVersions(t, dir)["org.example.echo"] == "1.1.0" })
	waitUntil(t, "log", func() bool {
		mu.Lock()
		defer mu.Unlock()
		return strings.Contains(strings.Join(logs, "\n"), "需要确认")
	})
	if v := installedVersions(t, dir); v["org.example.perm"] != "1.0.0" {
		t.Fatal("update that needs confirmation was applied")
	}
	if out, err := plugin(t, "", "auto", "off"); err != nil || !strings.Contains(out, "已关闭") {
		t.Fatalf("auto off: %v %s", err, out)
	}
	if _, err := plugin(t, "", "auto", "maybe"); err == nil {
		t.Fatal("bad auto value accepted")
	}
}

// Stopping anypath-agent run during a check is not reported as a failure.
func TestPluginAutoUpdateStopping(t *testing.T) {
	m := newMarket(t)
	m.publish("org.example.echo", "1.0.0", "echo")
	dir := loginDir(t, "https://space.example")
	if out, err := plugin(t, "", "install", "-y", "org.example.echo"); err != nil {
		t.Fatal(out, err)
	}
	saveSettings(dir, pluginSettings{AutoUpdate: true})
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	var logs []string
	updateRound(ctx, dir, func(f string, a ...any) { logs = append(logs, fmt.Sprintf(f, a...)) })
	if len(logs) != 0 {
		t.Fatalf("logged while stopping: %v", logs)
	}
}
