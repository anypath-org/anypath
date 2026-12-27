package plugins

import (
	"anypath/internal/language"
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Installed is a native plugin installed in a space.
type Installed struct {
	Package Package `json:"package"`
	Enabled bool    `json:"enabled"`
	// Network is how the program reaches the internet: "" follows the
	// device program, Direct uses no proxy, otherwise an HTTP proxy address.
	Network string `json:"network,omitempty"`
	// Notify: the user lets the program show notifications.
	Notify bool `json:"notify,omitempty"`
}

// Direct is the Installed.Network of a plugin that uses no proxy.
const Direct = "direct"

var proxyHost = regexp.MustCompile(`^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*$`)

// ParseProxy checks an HTTP proxy address, host:port with or without
// http://, and returns it as http://host:port.
func ParseProxy(address string) (string, error) {
	bad := errors.New("代理地址无效，请填写 HTTP 代理主机和端口，例如 127.0.0.1:7890")
	rest := strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(address), "http://"), "/")
	host, port, err := net.SplitHostPort(rest)
	if err != nil {
		return "", bad
	}
	if n, err := strconv.ParseUint(port, 10, 16); err != nil || n == 0 {
		return "", bad
	}
	if ip := net.ParseIP(host); ip == nil && !proxyHost.MatchString(host) {
		return "", bad
	}
	return "http://" + net.JoinHostPort(host, port), nil
}

// State of a plugin in the current space, reported to the shell.
type State struct {
	ID       string   `json:"id"`
	Version  string   `json:"version,omitempty"`
	State    string   `json:"state"` // downloading, starting, running, failed, stopped
	Error    string   `json:"error,omitempty"`
	Services []string `json:"services,omitempty"`
	// While downloading: bytes of the program that arrived, and all.
	Received int64 `json:"received,omitempty"`
	Size     int64 `json:"size,omitempty"`
}

// Supervision. Variables so tests can shorten them.
var (
	retryDelay = time.Second
	maxDelay   = 60 * time.Second
	failWindow = 10 * time.Minute
	failLimit  = 5
	startLimit = 30 * time.Second
	tellEvery  = 200 * time.Millisecond // progress of a download
)

// Host runs the native plugins of one space at a time. Programs live in
// <Root>/programs and are shared by all spaces; each space has its own data
// directories under <Root>/data.
type Host struct {
	Root     string
	Client   *http.Client
	Logf     func(format string, args ...any)
	OnChange func() // called after a plugin's state changed

	// OnNotice shows a notification of a plugin; without it none are shown.
	OnNotice func(Notice)

	// Legacy is the share list of the former built-in file service, handed
	// to plugins as ANYPATH_LEGACY_SHARES. Switch sets it.
	Legacy string

	// Proxy is the HTTP proxy of the client, for plugins that follow it.
	// Without one they keep the environment of this process.
	Proxy string

	// Peers returns the device proxy and its token for programs calling
	// other devices, or why they cannot now (openspec files-sync). Nil
	// means this device does not reach others.
	Peers func() (proxy, token string, err error)

	mu     sync.Mutex
	peers  net.Listener
	space  string
	procs  map[string]*proc
	failed map[string]State
}

// SpaceKey names a space's data directory.
func SpaceKey(space string) string {
	sum := sha256.Sum256([]byte(space))
	return hex.EncodeToString(sum[:])[:32]
}

// DataDir is the private directory of a plugin in a space.
func (h *Host) DataDir(space, id string) string {
	return filepath.Join(h.Root, "data", SpaceKey(space), id)
}

func (h *Host) logf(format string, args ...any) {
	if h.Logf != nil {
		h.Logf(format, args...)
	}
}

func (h *Host) changed() {
	if h.OnChange != nil {
		h.OnChange()
	}
}

// Switch makes space current with the given plugins. Plugins of another
// space stop; within the same space, plugins that were removed, disabled
// or changed version or proxy stop and new ones start. legacy is the share list of
// the built-in file service, if any, handed to plugins on start.
func (h *Host) Switch(space string, list []Installed, legacy string) {
	h.mu.Lock()
	if h.procs == nil {
		h.procs = map[string]*proc{}
	}
	var stop []*proc
	if space != h.space {
		for _, p := range h.procs {
			stop = append(stop, p)
		}
		h.procs = map[string]*proc{}
	}
	h.space, h.Legacy = space, legacy
	h.failed = map[string]State{}
	want := map[string]*Verified{}
	claimed := map[string]string{}
	var start []*Verified
	var verified []*Verified
	network := map[string]string{}
	notify := map[string]bool{}
	replaced := map[string]bool{}
	for _, item := range list {
		v, err := Verify(item.Package)
		if err != nil || !item.Enabled {
			continue
		}
		verified = append(verified, v)
		network[v.Manifest.ID] = item.Network
		notify[v.Manifest.ID] = item.Notify
		for _, id := range v.Manifest.Replaces {
			replaced[id] = true
		}
	}
	for _, v := range verified {
		id := v.Manifest.ID
		// Plugins without a program here run only their view; replaced
		// ones are taken over by the plugin that lists them.
		if _, dup := want[id]; dup || replaced[id] {
			continue
		}
		if _, ok := v.Manifest.Program(); !ok {
			continue
		}
		// Never fall back to a direct connection when a proxy was asked for.
		if n := network[id]; n != "" && n != Direct {
			address, err := ParseProxy(n)
			if err != nil {
				h.failed[id] = State{ID: id, Version: v.Manifest.Version, State: "failed", Error: "已选择走代理，但没有可用的代理地址"}
				continue
			}
			network[id] = address
		}
		conflict := ""
		for _, s := range v.Manifest.Services {
			if other, ok := claimed[s]; ok && other != id {
				conflict = s
			}
		}
		if conflict != "" {
			h.failed[id] = State{ID: id, Version: v.Manifest.Version, State: "failed", Error: "服务名冲突：" + conflict}
			continue
		}
		for _, s := range v.Manifest.Services {
			claimed[s] = id
		}
		want[id] = v
	}
	for id, p := range h.procs {
		if v, ok := want[id]; !ok || v.Manifest.Version != p.v.Manifest.Version || network[id] != p.network {
			stop = append(stop, p)
			delete(h.procs, id)
			continue
		}
		p.mu.Lock()
		p.notify = notify[id]
		p.mu.Unlock()
	}
	for id, v := range want {
		if _, ok := h.procs[id]; !ok {
			start = append(start, v)
		}
	}
	var procs []*proc
	for _, v := range start {
		p := h.newProc(space, v, network[v.Manifest.ID])
		p.notify = notify[v.Manifest.ID]
		h.procs[v.Manifest.ID] = p
		procs = append(procs, p)
	}
	h.mu.Unlock()
	// Old programs exit before new ones start: a plugin taking over another
	// one's data directory needs it closed, and services change hands.
	for _, p := range stop {
		p.stop()
	}
	for _, p := range procs {
		go p.loop()
	}
	h.changed()
}

// adopt hands a replaced plugin's data directory to v when v has none yet.
func (h *Host) adopt(space string, v *Verified) {
	to := h.DataDir(space, v.Manifest.ID)
	if _, err := os.Stat(to); err == nil {
		return
	}
	for _, id := range v.Manifest.Replaces {
		from := h.DataDir(space, id)
		if fi, err := os.Stat(from); err != nil || !fi.IsDir() {
			continue
		}
		if err := os.Rename(from, to); err != nil {
			h.logf("插件 %s 无法接管 %s 的数据：%v", v.Manifest.ID, id, err)
		} else {
			h.logf("插件 %s 接管了 %s 的数据", v.Manifest.ID, id)
		}
		return
	}
}

// Close stops all plugins.
func (h *Host) Close() {
	h.Switch("", nil, "")
}

// States reports the plugins of the current space.
func (h *Host) States() []State {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := []State{}
	for _, s := range h.failed {
		out = append(out, s)
	}
	for _, p := range h.procs {
		out = append(out, p.state())
	}
	slices.SortFunc(out, func(a, b State) int { return strings.Compare(a.ID, b.ID) })
	return out
}

// Services lists the services of running plugins.
func (h *Host) Services() []string {
	h.mu.Lock()
	defer h.mu.Unlock()
	var out []string
	for _, p := range h.procs {
		if p.address() != "" {
			out = append(out, p.v.Manifest.Services...)
		}
	}
	slices.Sort(out)
	return out
}

func (h *Host) running(match func(*proc) bool) *proc {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, p := range h.procs {
		if match(p) && p.address() != "" {
			return p
		}
	}
	return nil
}

// Service handles /svc/<name>/... for the plugin publishing name, or
// returns nil. The caller sets X-AnyPath-Peer; the plugin also receives
// its token.
func (h *Host) Service(name string) http.Handler {
	p := h.running(func(p *proc) bool { return slices.Contains(p.v.Manifest.Services, name) })
	if p == nil {
		return nil
	}
	return p.proxy(func(p string) (string, bool) {
		ok := canonical(p) && (p == "/svc/"+name || strings.HasPrefix(p, "/svc/"+name+"/"))
		return p, ok
	})
}

// Local sends a request to /local/<path> of a running plugin. Only the
// shell calls it; nothing from the network reaches it.
func (h *Host) Local(ctx context.Context, id, method, path string, header http.Header, body []byte) (*http.Response, error) {
	p := h.running(func(p *proc) bool { return p.v.Manifest.ID == id })
	if p == nil {
		for _, s := range h.States() {
			if s.ID == id && s.State == "downloading" {
				return nil, errors.New("插件程序正在下载，完成后即可使用")
			}
		}
		return nil, errors.New("插件未运行")
	}
	path = "/local/" + strings.TrimPrefix(path, "/")
	if !canonical(path) {
		return nil, errors.New("路径无效")
	}
	req, err := http.NewRequestWithContext(ctx, method, "http://"+p.address()+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	for k, v := range header {
		if k == "Content-Type" || k == "Accept" || k == "Accept-Language" {
			req.Header[k] = v
		}
	}
	req.Header.Set("X-AnyPath-Token", p.token)
	return localClient.Do(req)
}

// canonical rejects dot segments and empty segments, so a plugin never sees
// a service path that resolves elsewhere, such as /svc/x/../../local/.
func canonical(p string) bool {
	c := path.Clean(p)
	if strings.HasSuffix(p, "/") && c != "/" {
		c += "/"
	}
	return c == p
}

var localClient = &http.Client{Timeout: 2 * time.Minute}

// env is the environment a plugin program runs with. The proxy is passed in
// the variables most HTTP clients read; programs may still connect without it.
func (h *Host) env(space, id, network, token, peer string) []string {
	proxy := network
	if network == "" {
		proxy = h.Proxy
	}
	env := []string{}
	for _, kv := range os.Environ() {
		k, _, _ := strings.Cut(kv, "=")
		if strings.HasPrefix(k, "ANYPATH_") || k == "AGENT_KEY" {
			continue
		}
		switch strings.ToUpper(k) {
		case "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY":
			if proxy != "" {
				continue
			}
		}
		env = append(env, kv)
	}
	if proxy != "" && proxy != Direct {
		for k, v := range map[string]string{"HTTP_PROXY": proxy, "HTTPS_PROXY": proxy, "NO_PROXY": "localhost,127.0.0.1,::1"} {
			env = append(env, k+"="+v, strings.ToLower(k)+"="+v)
		}
	}
	env = append(env, "ANYPATH_DATA="+h.DataDir(space, id), "ANYPATH_TOKEN="+token)
	if peer != "" {
		if address := h.outbound(); address != "" {
			env = append(env, "ANYPATH_PEERS="+address, "ANYPATH_PEERS_TOKEN="+peer)
		}
	}
	h.mu.Lock()
	if h.Legacy != "" {
		env = append(env, "ANYPATH_LEGACY_SHARES="+h.Legacy)
	}
	h.mu.Unlock()
	return env
}

// Command prepares the program of a verified plugin to run a command line
// (anypath-agent plugin exec) with the same data directory.
func (h *Host) Command(ctx context.Context, space string, v *Verified, network string, args []string) (*exec.Cmd, error) {
	path := ProgramPath(h.Root, &v.Manifest)
	if _, err := os.Stat(path); err != nil {
		return nil, errors.New("插件程序未安装")
	}
	data := h.DataDir(space, v.Manifest.ID)
	h.adopt(space, v)
	if err := os.MkdirAll(data, 0700); err != nil {
		return nil, err
	}
	cmd := exec.CommandContext(ctx, path, args...)
	cmd.Env = append(h.env(space, v.Manifest.ID, network, randomToken(), ""), "ANYPATH_LANGUAGE="+language.Code())
	cmd.Dir = data
	return cmd, nil
}

func randomToken() string {
	b := make([]byte, 32)
	rand.Read(b)
	return hex.EncodeToString(b)
}

type proc struct {
	h     *Host
	space string
	v     *Verified
	token string
	// network as in Installed, with a checked proxy address.
	network string
	ctx     context.Context
	stopF   context.CancelFunc
	done    chan struct{}

	mu       sync.Mutex
	addr     string
	st       string
	err      string
	received int64     // of the program, while downloading
	told     time.Time // when that was last reported
	// peer is the credential of the current run for outbound calls.
	peer string
	// notify: the user lets the program show notifications.
	notify bool
}

func (h *Host) newProc(space string, v *Verified, network string) *proc {
	ctx, cancel := context.WithCancel(context.Background())
	return &proc{h: h, space: space, v: v, network: network, token: randomToken(), ctx: ctx, stopF: cancel, done: make(chan struct{}), st: "starting"}
}

func (p *proc) set(addr, st, err string) {
	p.mu.Lock()
	p.addr, p.st, p.err = addr, st, err
	p.mu.Unlock()
	p.h.changed()
}

// arrived notes the progress of the download and reports it now and then.
func (p *proc) arrived(n int64) {
	p.mu.Lock()
	p.received = n
	tell := time.Since(p.told) >= tellEvery
	if tell {
		p.told = time.Now()
	}
	p.mu.Unlock()
	if tell {
		p.h.changed()
	}
}

func (p *proc) address() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.addr
}

func (p *proc) state() State {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := State{ID: p.v.Manifest.ID, Version: p.v.Manifest.Version, State: p.st, Error: p.err}
	if p.st == "downloading" {
		program, _ := p.v.Manifest.Program()
		s.Received, s.Size = p.received, program.Size
	}
	if p.addr != "" {
		s.Services = p.v.Manifest.Services
	}
	return s
}

func (p *proc) stop() {
	p.stopF()
	<-p.done
}

func (p *proc) loop() {
	defer close(p.done)
	if !Fetched(p.h.Root, p.v) {
		p.set("", "downloading", "")
	}
	// A download that fails is tried again: networks drop connections.
	var path string
	for delay := retryDelay; ; delay = min(maxDelay, delay*2) {
		var err error
		if path, err = fetch(p.ctx, p.h.client(), p.h.Root, p.v, p.arrived); err == nil {
			break
		}
		if p.ctx.Err() != nil {
			return
		}
		if errors.Is(err, ErrProgram) || errors.Is(err, ErrUnsupported) {
			p.set("", "failed", err.Error())
			return
		}
		p.h.logf("插件 %s：%v，%v 后重试", p.v.Manifest.ID, err, delay)
		p.set("", "downloading", err.Error())
		select {
		case <-p.ctx.Done():
			return
		case <-time.After(delay):
		}
	}
	p.set("", "starting", "")
	data := p.h.DataDir(p.space, p.v.Manifest.ID)
	p.h.adopt(p.space, p.v)
	if err := os.MkdirAll(data, 0700); err != nil {
		p.set("", "failed", err.Error())
		return
	}
	var fails []time.Time
	delay := retryDelay
	for {
		began := time.Now()
		err := p.run(path, data)
		if p.ctx.Err() != nil {
			p.set("", "stopped", "")
			return
		}
		now := time.Now()
		if now.Sub(began) > failWindow {
			delay = retryDelay
		}
		fails = append(fails, now)
		for len(fails) > 0 && now.Sub(fails[0]) > failWindow {
			fails = fails[1:]
		}
		msg := "插件程序已退出"
		if err != nil {
			msg = err.Error()
		}
		if len(fails) >= failLimit {
			p.h.logf("插件 %s 连续失败，已停止：%s", p.v.Manifest.ID, msg)
			p.set("", "failed", "插件程序连续异常退出，已停止："+msg)
			return
		}
		p.h.logf("插件 %s 退出：%s，%v 后重启", p.v.Manifest.ID, msg, delay)
		p.set("", "starting", msg)
		select {
		case <-p.ctx.Done():
			p.set("", "stopped", "")
			return
		case <-time.After(delay):
		}
		delay = min(maxDelay, delay*2)
	}
}

func (h *Host) client() *http.Client {
	if h.Client != nil {
		return h.Client
	}
	return http.DefaultClient
}

// run starts the program once and waits for it to exit. The program
// listens on ANYPATH_LISTEN and reports its address on the first line of
// its output; later lines may ask for notifications.
func (p *proc) run(path, data string) error {
	cmd := exec.CommandContext(p.ctx, path)
	// Each run gets its own outbound credential; it ends with the run.
	peer := randomToken()
	p.mu.Lock()
	p.peer = peer
	p.mu.Unlock()
	defer func() {
		p.mu.Lock()
		p.peer = ""
		p.mu.Unlock()
	}()
	cmd.Env = append(p.h.env(p.space, p.v.Manifest.ID, p.network, p.token, peer), "ANYPATH_LISTEN=127.0.0.1:0")
	cmd.Dir = data
	if runtime.GOOS != "windows" {
		cmd.Cancel = func() error { return cmd.Process.Signal(os.Interrupt) }
	}
	cmd.WaitDelay = 5 * time.Second
	hideWindow(cmd)
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	cmd.Stderr = logWriter{p}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("无法启动插件程序：%w", err)
	}
	lines := bufio.NewReader(out)
	first := make(chan string, 1)
	go func() {
		s, _ := lines.ReadString('\n')
		first <- strings.TrimSpace(s)
		p.notices(lines)
	}()
	var addr string
	select {
	case addr = <-first:
	case <-time.After(startLimit):
	case <-p.ctx.Done():
	}
	if host, port, err := net.SplitHostPort(addr); err != nil || host != "127.0.0.1" || port == "" || port == "0" {
		cmd.Process.Kill()
		cmd.Wait()
		return errors.New("插件程序没有报告监听地址")
	}
	p.set(addr, "running", "")
	err = cmd.Wait()
	p.set("", "starting", "")
	return err
}

type logWriter struct{ p *proc }

func (w logWriter) Write(b []byte) (int, error) {
	for _, line := range strings.Split(strings.TrimRight(string(b), "\n"), "\n") {
		w.p.h.logf("[%s] %s", w.p.v.Manifest.ID, line)
	}
	return len(b), nil
}

// proxy forwards to the plugin with its token. Requests whose path is not
// accepted get 404 without reaching the plugin.
func (p *proc) proxy(accept func(string) (string, bool)) http.Handler {
	rp := &httputil.ReverseProxy{
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.Out.URL.Scheme = "http"
			pr.Out.URL.Host = p.address()
			pr.Out.Host = "plugin"
			pr.Out.Header.Set("X-AnyPath-Token", p.token)
		},
		FlushInterval: -1,
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, e error) {
			http.Error(w, "插件服务不可用", 502)
		},
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := accept(r.URL.Path); !ok || p.address() == "" {
			http.NotFound(w, r)
			return
		}
		rp.ServeHTTP(w, r)
	})
}

// outbound starts the entry through which programs call other devices,
// once, and returns its address; "" when this device reaches no others.
func (h *Host) outbound() string {
	if h.Peers == nil {
		return ""
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.peers == nil {
		ln, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			h.logf("无法开启插件程序的出站入口：%v", err)
			return ""
		}
		h.peers = ln
		go http.Serve(ln, http.HandlerFunc(h.forward))
	}
	return "http://" + h.peers.Addr().String()
}

var peerPath = regexp.MustCompile(`^/d/([a-f0-9]{32})/([a-z][a-z0-9-]{1,31})(/.*)?$`)

// caller finds the running program whose outbound credential this is.
func (h *Host) caller(token string) *proc {
	if token == "" {
		return nil
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, p := range h.procs {
		p.mu.Lock()
		ok := p.peer != "" && subtle.ConstantTimeCompare([]byte(p.peer), []byte(token)) == 1
		p.mu.Unlock()
		if ok {
			return p
		}
	}
	return nil
}

// forward sends a program's request for /d/<device>/<service>/... to the
// device proxy when its manifest declares the service.
func (h *Host) forward(w http.ResponseWriter, r *http.Request) {
	p := h.caller(r.Header.Get("X-AnyPath-Token"))
	if p == nil {
		http.Error(w, "凭据无效", 401)
		return
	}
	m := peerPath.FindStringSubmatch(r.URL.Path)
	if m == nil || !canonical(r.URL.Path) || !canonical(r.URL.EscapedPath()) {
		http.Error(w, "路径无效", 400)
		return
	}
	if m[2] == "info" || !slices.Contains(p.v.Manifest.Services, m[2]) {
		http.Error(w, "未声明服务 "+m[2], 403)
		return
	}
	proxy, token, err := h.Peers()
	if err != nil {
		http.Error(w, err.Error(), 503)
		return
	}
	target, err := url.Parse(proxy)
	if err != nil || proxy == "" {
		http.Error(w, "本机设备未运行", 503)
		return
	}
	rp := &httputil.ReverseProxy{
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.Out.URL.Scheme = target.Scheme
			pr.Out.URL.Host = target.Host
			pr.Out.Host = target.Host
			pr.Out.Header.Set("X-AnyPath-Token", token)
		},
		FlushInterval: -1,
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, e error) {
			http.Error(w, "本机设备未运行", 503)
		},
	}
	rp.ServeHTTP(w, r)
}
