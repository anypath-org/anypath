package main

import (
	"anypath/internal/language"
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"anypath/internal/mesh"
	"anypath/internal/plugins"
)

// cmdHost serves the desktop shell, which starts it with the client and
// keeps it until the client quits (stdin closes). It runs the native
// plugins of the open space and, once the shell starts it, the device of
// the signed-in account in the same process.
//
// Each stdin line is a request {"seq": n, "op": ..., ...}; each gets one
// reply {"seq": n, "value": ...} or {"seq": n, "error": "..."}. Other
// stdout lines are events: {"event": "node", "report": ...},
// {"event": "plugins", "plugins": [...]} and
// {"event": "notice", "notice": plugins.Notice}. Requests to plugins are
// answered as they finish, all others in order.
//
// Requests:
//
//	space     {"space": origin, "legacy": path, "plugins": [Installed]} switches
//	          the running plugins; the device stops when the space changes.
//	start     mesh.Start plus "publish": the device; publish when the space
//	          declares a device network. Without a credential the stored one
//	          is used and null is returned when there is none.
//	stop      stops the device.
//	status    latest device report or null.
//	plugins   plugin states.
//	local     {"id", "method", "path", "type", "body", "language"} to the
//	          plugin's /local/.
//	uninstall {"id"} removes a plugin's programs.
func cmdHost(args []string, stdin io.Reader, stdout io.Writer) error {
	fs := flag.NewFlagSet("host", flag.ContinueOnError)
	root := fs.String("root", "", language.T("插件目录"))
	proxy := fs.String("proxy", "", language.T("客户端使用的 HTTP 代理：下载插件程序，并交给跟随客户端的插件"))
	if err := fs.Parse(args); err != nil {
		return err
	}
	if !filepath.IsAbs(*root) {
		return errors.New("invalid plugin directory")
	}
	client, err := proxied(pluginClient, *proxy)
	if err != nil {
		return err
	}
	var mu sync.Mutex
	enc := json.NewEncoder(stdout)
	write := func(v any) {
		mu.Lock()
		enc.Encode(v)
		mu.Unlock()
	}
	h := &plugins.Host{Root: *root, Client: client, Proxy: *proxy, Logf: func(f string, a ...any) { fmt.Fprintf(os.Stderr, f+"\n", a...) }}
	h.OnChange = func() { write(map[string]any{"event": "plugins", "plugins": h.States()}) }
	h.OnNotice = func(n plugins.Notice) { write(map[string]any{"event": "notice", "notice": n}) }
	defer h.Close()
	d := &device{emit: func(r mesh.Report) { write(map[string]any{"event": "node", "report": r}) }}
	defer d.stop()
	h.Peers = d.peers
	in := bufio.NewScanner(stdin)
	// Requests carry signed plugin packages of up to 2.2 MB each.
	in.Buffer(make([]byte, 64<<10), 32<<20)
	for in.Scan() {
		var req struct {
			Seq int64 `json:"seq"`
			Op  string
		}
		line := append([]byte(nil), in.Bytes()...)
		if json.Unmarshal(line, &req) != nil {
			write(map[string]any{"error": "invalid request"})
			continue
		}
		answer := func() {
			value, err := hostRequest(h, d, req.Op, line)
			if err != nil {
				write(map[string]any{"seq": req.Seq, "error": err.Error()})
			} else {
				write(map[string]any{"seq": req.Seq, "value": value})
			}
		}
		// A plugin waiting for its server must not hold up the others.
		if req.Op == "local" {
			go answer()
		} else {
			answer()
		}
	}
	return nil
}

func hostRequest(h *plugins.Host, d *device, op string, line []byte) (any, error) {
	switch op {
	case "space":
		var r struct {
			Space   string              `json:"space"`
			Legacy  string              `json:"legacy"`
			Plugins []plugins.Installed `json:"plugins"`
		}
		if err := json.Unmarshal(line, &r); err != nil {
			return nil, errors.New("invalid request")
		}
		if d.server() != "" && d.server() != r.Space {
			d.stop()
		}
		h.Switch(r.Space, r.Plugins, r.Legacy)
		return h.States(), nil
	case "start":
		var r struct {
			mesh.Start
			Publish bool `json:"publish"`
		}
		if err := json.Unmarshal(line, &r); err != nil {
			return nil, errors.New("invalid request")
		}
		if r.Publish {
			r.Services = h
		}
		return d.start(r.Start)
	case "stop":
		d.stop()
		return nil, nil
	case "status":
		return d.status(), nil
	case "plugins":
		return h.States(), nil
	case "local":
		var r struct {
			ID, Method, Path, Type, Body, Language string
		}
		if err := json.Unmarshal(line, &r); err != nil || r.ID == "" {
			return nil, errors.New("invalid request")
		}
		method := strings.ToUpper(r.Method)
		if method == "" {
			method = "GET"
		}
		header := http.Header{}
		if r.Type != "" {
			header.Set("Content-Type", r.Type)
		}
		if r.Language != "" {
			header.Set("Accept-Language", r.Language)
		}
		resp, err := h.Local(context.Background(), r.ID, method, r.Path, header, []byte(r.Body))
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		b, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		if err != nil {
			return nil, err
		}
		return map[string]any{"status": resp.StatusCode, "type": resp.Header.Get("Content-Type"), "body": string(b)}, nil
	case "uninstall":
		var r struct{ ID string }
		if err := json.Unmarshal(line, &r); err != nil || !validID(r.ID) {
			return nil, errors.New("invalid request")
		}
		return nil, os.RemoveAll(filepath.Join(h.Root, "programs", r.ID))
	}
	return nil, errors.New("unknown request")
}

func validID(id string) bool {
	if id == "" || strings.Contains(id, "..") || strings.ContainsAny(id, `/\`) {
		return false
	}
	return true
}

// device is the account node run by the host, if any.
type device struct {
	emit    func(mesh.Report)
	mu      sync.Mutex
	session *mesh.Session
	srv     string
	// publish: the space declares a device network.
	publish bool
}

// peers is the device proxy for plugin programs calling other devices.
func (d *device) peers() (string, string, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.session == nil {
		return "", "", errors.New("本机设备未运行")
	}
	if !d.publish {
		return "", "", errors.New("此空间未启用设备组网")
	}
	st := d.session.Last().Status
	if st == nil {
		return "", "", errors.New("本机设备未运行")
	}
	return st.Proxy, st.Token, nil
}

func (d *device) server() string {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.srv
}

func (d *device) start(start mesh.Start) (any, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.session != nil && d.srv == start.Server && start.Credential == nil {
		select {
		case <-d.session.Done():
		default:
			return d.session.Last(), nil
		}
	}
	if d.session != nil {
		d.session.Close()
		d.session, d.srv = nil, ""
	}
	if start.Credential == nil {
		if _, err := mesh.LoadCredential(start.Dir); err != nil {
			return nil, nil
		}
	}
	s, first, err := mesh.Open(start, d.emit)
	if err != nil {
		return nil, err
	}
	d.session, d.srv, d.publish = s, start.Server, start.Services != nil
	return first, nil
}

func (d *device) status() any {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.session == nil {
		return nil
	}
	select {
	case <-d.session.Done():
		if last := d.session.Last(); last.Revoked {
			return last
		}
		d.session, d.srv = nil, ""
		return nil
	default:
		return d.session.Last()
	}
}

func (d *device) stop() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.session != nil {
		d.session.Close()
		d.session, d.srv = nil, ""
	}
}

// proxied returns c sending its requests through the HTTP proxy at address,
// the client proxy of the desktop app. Without an address it returns c.
func proxied(c *http.Client, address string) (*http.Client, error) {
	if address == "" {
		return c, nil
	}
	u, err := url.Parse(address)
	if err != nil || u.Scheme != "http" || u.Host == "" || u.User != nil || strings.Trim(u.Path, "/") != "" || u.RawQuery != "" {
		return nil, errors.New("invalid proxy")
	}
	tr := http.DefaultTransport.(*http.Transport).Clone()
	tr.Proxy = http.ProxyURL(u)
	return &http.Client{Transport: tr, Timeout: c.Timeout, CheckRedirect: c.CheckRedirect}, nil
}
