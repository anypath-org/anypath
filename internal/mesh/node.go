// Package mesh runs a device of an official AnyPath account: it keeps a
// tunnel to the account server, joins the account's private network with
// an embedded tsnet node, publishes the services of native plugins to the
// account's other devices, and exposes a token-protected local proxy that
// reaches other devices directly, through a relay, or through the account
// server. See docs/decisions/0009-device-mesh.md and 0011.
package mesh

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"tailscale.com/client/local"
	"tailscale.com/tailcfg"
	"tailscale.com/tsnet"
)

// Credential identifies this device to the account server.
type Credential struct {
	ID         string `json:"id"`
	Credential string `json:"credential"`
	Server     string `json:"server,omitempty"`
}

const credentialFile = "device.json"

// SaveCredential stores the credential readable only by the current user.
func SaveCredential(dir string, c Credential) error {
	if len(c.ID) != 32 || !strings.HasPrefix(c.Credential, "apd_") {
		return errors.New("设备凭据无效")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	b, _ := json.Marshal(c)
	tmp := filepath.Join(dir, credentialFile+".tmp")
	if err := os.WriteFile(tmp, b, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(dir, credentialFile))
}

// LoadCredential reads the stored credential.
func LoadCredential(dir string) (Credential, error) {
	var c Credential
	b, err := os.ReadFile(filepath.Join(dir, credentialFile))
	if err != nil {
		return c, err
	}
	if json.Unmarshal(b, &c) != nil || len(c.ID) != 32 || !strings.HasPrefix(c.Credential, "apd_") {
		return c, errors.New("设备凭据无效")
	}
	return c, nil
}

// Forget removes the credential and all private network state.
func Forget(dir string) error {
	for _, name := range []string{credentialFile, "mesh.json", "tailnet"} {
		if err := os.RemoveAll(filepath.Join(dir, name)); err != nil {
			return err
		}
	}
	return nil
}

// ErrRevoked is returned by Run when the server no longer accepts the
// credential.
var ErrRevoked = errors.New("设备已被吊销，请重新登录")

// Config describes a node.
type Config struct {
	Server string // account server origin, https (http only for loopback)
	Dir    string // private state directory
	// Proxy is an optional HTTP proxy for connections to the account server.
	Proxy string
	// Platform is the system this device runs, sent to the account server
	// on connect so it can correct the device's record. Optional: only the
	// device program sets it; clients register the right platform.
	Platform string
	// Services publishes plugin services under /svc/<name>/. Optional.
	Services Services
	Logf     func(format string, args ...any)
}

// Node is a running device.
type Node struct {
	cfg    Config
	cred   Credential
	server *url.URL
	client *http.Client
	logf   func(string, ...any)

	listen   net.Listener
	token    string
	services http.Handler

	mu    sync.Mutex
	ts    *tsnet.Server
	lc    *local.Client
	self  tailcfg.UserID
	state string // "", "joining", "online", "offline", "disabled"
	stop  chan struct{}
	paths paths
}

// Status is reported to the shell.
type Status struct {
	ID    string `json:"id"`
	Proxy string `json:"proxy"`
	Token string `json:"token"`
	Mesh  string `json:"mesh"`
}

func serverURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return nil, errors.New("invalid server URL")
	}
	loopback := u.Hostname() == "127.0.0.1" || u.Hostname() == "::1" || u.Hostname() == "localhost"
	if u.Scheme != "https" && !(u.Scheme == "http" && loopback) {
		return nil, errors.New("server URL requires HTTPS")
	}
	u.Path = ""
	return u, nil
}

// New prepares a node from the stored credential and starts the local
// proxy listener.
func New(cfg Config) (*Node, error) {
	u, err := serverURL(cfg.Server)
	if err != nil {
		return nil, err
	}
	cred, err := LoadCredential(cfg.Dir)
	if err != nil {
		return nil, err
	}
	tr := http.DefaultTransport.(*http.Transport).Clone()
	if cfg.Proxy != "" {
		p, err := url.Parse(cfg.Proxy)
		if err != nil || p.Scheme != "http" || p.Host == "" || p.User != nil {
			return nil, errors.New("invalid server proxy")
		}
		tr.Proxy = http.ProxyURL(p)
	}
	logf := cfg.Logf
	if logf == nil {
		logf = func(string, ...any) {}
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	n := &Node{
		cfg: cfg, cred: cred, server: u, logf: logf, listen: ln, token: randomToken(),
		client: &http.Client{Transport: tr, Timeout: 30 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		stop:   make(chan struct{}),
	}
	n.services = n.serviceMux()
	return n, nil
}

// Services is the table of services a device publishes besides info.
type Services interface {
	// Service returns the handler of a running service, or nil.
	Service(name string) http.Handler
	// Services lists the running services.
	Services() []string
}

// PeerHeader tells a service which device sent the request: a device ID,
// or "session" for the account's web session through the server. Entry
// points set it; a value from the caller is never passed on.
const PeerHeader = "X-AnyPath-Peer"

// MaxBody limits a request body to a service. Larger files are uploaded in
// parts by the service's own protocol.
const MaxBody = 64 << 20

var serviceName = regexp.MustCompile(`^[a-z][a-z0-9-]{1,31}$`)

// serviceMux serves /svc/info and /svc/<name>/... Requests must already
// carry PeerHeader set by the entry point.
func (n *Node) serviceMux() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rest, ok := strings.CutPrefix(r.URL.Path, "/svc/")
		name, _, _ := strings.Cut(rest, "/")
		if !ok {
			http.NotFound(w, r)
			return
		}
		if (rest == "info" || rest == "info/") && (r.Method == "GET" || r.Method == "HEAD") {
			list := []string{}
			if n.cfg.Services != nil {
				list = append(list, n.cfg.Services.Services()...)
			}
			info := map[string]any{"id": n.cred.ID, "services": list}
			if f := firewallState(); f != "" {
				info["firewall"] = f
			}
			writeJSON(w, info)
			return
		}
		var h http.Handler
		if serviceName.MatchString(name) && name != "info" && n.cfg.Services != nil {
			h = n.cfg.Services.Service(name)
		}
		if h == nil {
			http.Error(w, "服务不存在", 404)
			return
		}
		switch r.Method {
		case "GET", "HEAD", "PUT", "POST", "DELETE":
		default:
			http.Error(w, "method not allowed", 405)
			return
		}
		if r.ContentLength > MaxBody {
			http.Error(w, "请求体过大", 413)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, MaxBody)
		h.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}

// Status reports the local proxy and the private network state.
func (n *Node) Status() Status {
	n.mu.Lock()
	defer n.mu.Unlock()
	return Status{ID: n.cred.ID, Proxy: "http://" + n.listen.Addr().String(), Token: n.token, Mesh: n.state}
}

func (n *Node) setState(s string) {
	n.mu.Lock()
	n.state = s
	n.mu.Unlock()
}

// Run serves until ctx ends or the credential is revoked.
func (n *Node) Run(ctx context.Context) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	revoked := make(chan struct{}, 1)
	proxy := &http.Server{Handler: n.proxyHandler(), ReadHeaderTimeout: 10 * time.Second}
	go proxy.Serve(n.listen)
	defer proxy.Close()
	go n.tunnel(ctx, func() {
		select {
		case revoked <- struct{}{}:
		default:
		}
	})
	go n.meshLoop(ctx)
	defer n.closeMesh()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-revoked:
		return ErrRevoked
	}
}

func (n *Node) api(ctx context.Context, method, path string, body any, out any) (int, error) {
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, n.server.String()+path, rd)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Authorization", "Bearer "+n.cred.Credential)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := n.client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 == 2 && out != nil {
		if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<16)).Decode(out); err != nil {
			return resp.StatusCode, err
		}
	}
	return resp.StatusCode, nil
}

// ---- private network ----

type meshConfig struct {
	Control string `json:"control"`
}

type joinResponse struct {
	Control  string `json:"control"`
	Key      string `json:"key"`
	Hostname string `json:"hostname"`
}

func controlURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || u.User != nil {
		return errors.New("invalid control URL")
	}
	loopback := u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"
	if u.Scheme != "https" && !(u.Scheme == "http" && loopback) {
		return errors.New("control URL requires HTTPS")
	}
	return nil
}

func (n *Node) meshLoop(ctx context.Context) {
	delay := 10 * time.Second
	for {
		err := n.startMesh(ctx)
		if err == nil {
			return
		}
		if ctx.Err() != nil {
			return
		}
		n.logf("组网暂不可用：%v，%v 后重试", err, delay)
		select {
		case <-ctx.Done():
			return
		case <-time.After(delay):
		}
		delay = min(10*time.Minute, delay*2)
	}
}

var errMeshDisabled = errors.New("账号服务器未启用组网")

func (n *Node) startMesh(ctx context.Context) error {
	dir := filepath.Join(n.cfg.Dir, "tailnet")
	confFile := filepath.Join(n.cfg.Dir, "mesh.json")
	var conf meshConfig
	key := ""
	b, err := os.ReadFile(confFile)
	_, stateErr := os.Stat(filepath.Join(dir, "tailscaled.state"))
	if err != nil || json.Unmarshal(b, &conf) != nil || controlURL(conf.Control) != nil || stateErr != nil {
		n.setState("joining")
		var j joinResponse
		code, err := n.api(ctx, "POST", "/api/mesh/join", struct{}{}, &j)
		switch {
		case code == 503:
			n.setState("disabled")
			return errMeshDisabled
		case err != nil:
			n.setState("offline")
			return err
		case code != 200:
			n.setState("offline")
			return fmt.Errorf("join: status %d", code)
		}
		if err := controlURL(j.Control); err != nil || j.Hostname != n.cred.ID {
			n.setState("offline")
			return errors.New("join: invalid response")
		}
		os.RemoveAll(dir)
		conf.Control = j.Control
		key = j.Key
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	// ControlURL is always set explicitly: tsnet otherwise falls back to the
	// Tailscale coordination server.
	s := &tsnet.Server{
		Dir: dir, Hostname: n.cred.ID, ControlURL: conf.Control, AuthKey: key,
		Logf: func(string, ...any) {}, UserLogf: func(string, ...any) {},
	}
	upCtx, cancel := context.WithTimeout(ctx, 90*time.Second)
	st, err := s.Up(upCtx)
	cancel()
	if err != nil {
		s.Close()
		// A deleted node cannot log in again; join afresh next time.
		os.Remove(filepath.Join(dir, "tailscaled.state"))
		n.setState("offline")
		return err
	}
	if key != "" {
		b, _ := json.Marshal(conf)
		os.WriteFile(confFile, b, 0600)
	}
	lc, err := s.LocalClient()
	if err != nil {
		s.Close()
		return err
	}
	ln, err := s.Listen("tcp", ":80")
	if err != nil {
		s.Close()
		return err
	}
	srv := &http.Server{Handler: n.peerHandler(lc, st.Self.UserID), ReadHeaderTimeout: 10 * time.Second}
	go srv.Serve(ln)
	n.mu.Lock()
	n.ts, n.lc, n.self, n.state = s, lc, st.Self.UserID, "online"
	n.mu.Unlock()
	n.logf("已加入组网 %v", st.TailscaleIPs)
	return nil
}

func (n *Node) closeMesh() {
	n.mu.Lock()
	s := n.ts
	n.ts, n.lc = nil, nil
	n.mu.Unlock()
	if s != nil {
		s.Close()
	}
}

// peerHandler serves services to the account's other devices. The access
// policy already isolates accounts; WhoIs checks it again.
func (n *Node) peerHandler(lc *local.Client, self tailcfg.UserID) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		who, err := lc.WhoIs(r.Context(), r.RemoteAddr)
		if err != nil || who.Node == nil || who.Node.User != self {
			http.Error(w, "forbidden", 403)
			return
		}
		peer := who.Node.Hostinfo.Hostname()
		if !deviceID.MatchString(peer) {
			http.Error(w, "forbidden", 403)
			return
		}
		r.Header.Set(PeerHeader, peer)
		n.services.ServeHTTP(w, r)
	})
}

// dialPeer connects to device id over the private network.
func (n *Node) dialPeer(ctx context.Context, id string) (net.Conn, error) {
	n.mu.Lock()
	s, lc := n.ts, n.lc
	n.mu.Unlock()
	if s == nil {
		return nil, errors.New("not joined")
	}
	st, err := lc.Status(ctx)
	if err != nil {
		return nil, err
	}
	for _, p := range st.Peer {
		if p.HostName == id && len(p.TailscaleIPs) > 0 {
			return s.Dial(ctx, "tcp", net.JoinHostPort(p.TailscaleIPs[0].String(), "80"))
		}
	}
	return nil, errors.New("peer not in network")
}

// pathClient returns the private network's local client, or nil.
func (n *Node) pathClient() pathClient {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.lc == nil {
		return nil
	}
	return n.lc
}

// route describes how a peer is currently reached.
func (n *Node) route(ctx context.Context, id string) string {
	return n.paths.route(ctx, n.pathClient(), id)
}

// diagnose checks how this device reaches device id.
func (n *Node) diagnose(ctx context.Context, id string) Diagnosis {
	if id == n.cred.ID {
		return Diagnosis{Mesh: n.Status().Mesh, Route: "local"}
	}
	return diagnose(ctx, n.pathClient(), n.Status().Mesh, id)
}
