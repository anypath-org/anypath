package main

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/net/http2"
)

// One device per deployment. Keep private notifications separate from the
// public, version-only channel.
type hub struct {
	mu        sync.Mutex
	key       string
	deviceKey string
	grant     *grant
	device    *http2.ClientConn
	fallback  http.RoundTripper
	watchers  map[chan string]string
	versions  map[string]string
}

// Subscriber kinds. Private events carry no version; each public channel
// receives only the version of its own manifest.
const (
	private = ""
	stable  = "stable"
	beta    = "beta"
)

func newHub(key string) *hub {
	return &hub{key: key, watchers: make(map[chan string]string), versions: make(map[string]string), fallback: &http.Transport{ResponseHeaderTimeout: 15 * time.Second}}
}
func (h *hub) connected() bool { h.mu.Lock(); defer h.mu.Unlock(); return h.device != nil }
func (h *hub) RoundTrip(r *http.Request) (*http.Response, error) {
	h.mu.Lock()
	device := h.device
	key := h.deviceKey
	h.mu.Unlock()
	// Never replay an in-flight command on a different transport.
	if device != nil {
		out := r.Clone(r.Context())
		out.Header.Set("Authorization", "Bearer "+key)
		return device.RoundTrip(out)
	}
	return h.fallback.RoundTrip(r)
}
func (h *hub) notify(event string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.broadcast(event, private)
}
func (h *hub) broadcast(event string, kind string) {
	public := kind != private
	for q, k := range h.watchers {
		if k != kind {
			continue
		}
		select {
		case q <- event:
		default:
			// Collapse a backlog to a single catch-up message.
			select {
			case <-q:
			default:
			}
			if public {
				q <- event
			} else {
				q <- "sync"
			}
		}
	}
}

// Stable X.Y.Z, beta X.Y.Z-beta.N (N 1-98). See docs/decisions/0007.
var (
	stablePattern = regexp.MustCompile(`^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$`)
	betaPattern   = regexp.MustCompile(`^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})(-beta\.([1-9]|[1-8][0-9]|9[0-8]))?$`)
)

// Platforms are released on their own: next to a channel's combined manifest
// lies one manifest per target, named after its manifest key. Must match
// Target in web/src-tauri/update-source/src/lib.rs.
var releaseTargets = []string{"windows-x86_64", "windows-aarch64", "darwin-x86_64", "darwin-aarch64", "linux-x86_64-appimage", "linux-aarch64-appimage", "android-aarch64"}

// The beta manifest may point to a beta or a promoted stable release.
// channel is "stable", "beta" or either followed by "/" and a target.
func (h *hub) loadRelease(path string, channel string) {
	var m struct{ Version string }
	pattern := stablePattern
	if channel == beta || strings.HasPrefix(channel, beta+"/") {
		pattern = betaPattern
	}
	b, err := os.ReadFile(path)
	if err != nil || json.Unmarshal(b, &m) != nil || !pattern.MatchString(m.Version) {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if m.Version != h.versions[channel] {
		h.versions[channel] = m.Version
		h.broadcast(m.Version, channel)
	}
}
func (h *hub) events(w http.ResponseWriter, r *http.Request) { h.subscribe(w, r, private) }
func (h *hub) releases(w http.ResponseWriter, r *http.Request) {
	h.publicChannel(w, r, stable)
}
func (h *hub) betaReleases(w http.ResponseWriter, r *http.Request) {
	h.publicChannel(w, r, beta)
}

// releaseRoutes serves the release signals: one per channel for clients that
// read the combined manifest, and one per channel and target.
func (h *hub) releaseRoutes(m *http.ServeMux) {
	m.HandleFunc("GET /ws/releases", h.releases)
	m.HandleFunc("GET /ws/releases/beta", h.betaReleases)
	target := func(channel string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if !slices.Contains(releaseTargets, r.PathValue("target")) {
				http.NotFound(w, r)
				return
			}
			h.publicChannel(w, r, channel+"/"+r.PathValue("target"))
		}
	}
	m.HandleFunc("GET /ws/releases/{target}", target(stable))
	m.HandleFunc("GET /ws/releases/beta/{target}", target(beta))
}
func (h *hub) publicChannel(w http.ResponseWriter, r *http.Request, kind string) {
	if r.URL.Query().Has("channel") {
		http.NotFound(w, r)
		return
	}
	h.subscribe(w, r, kind)
}
func (h *hub) subscribe(w http.ResponseWriter, r *http.Request, kind string) {
	ws, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer ws.CloseNow()
	ctx := ws.CloseRead(r.Context())
	q := make(chan string, 1)
	h.mu.Lock()
	h.watchers[q] = kind
	if kind == private {
		q <- "sync"
	} else if v := h.versions[kind]; v != "" {
		q <- v
	}
	h.mu.Unlock()
	defer func() { h.mu.Lock(); delete(h.watchers, q); h.mu.Unlock() }()
	tick := time.NewTicker(20 * time.Second)
	defer tick.Stop()
	for {
		var event string
		select {
		case <-ctx.Done():
			return
		case event = <-q:
		case <-tick.C:
			event = "ping"
		}
		limit, cancel := context.WithTimeout(ctx, 8*time.Second)
		err = ws.Write(limit, websocket.MessageText, []byte(event))
		if err == nil && event == "ping" {
			err = ws.Ping(limit)
		}
		cancel()
		if err != nil {
			return
		}
	}
}

func (h *hub) agent(w http.ResponseWriter, r *http.Request) {
	key, present := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !present || !h.allows(key) {
		http.Error(w, "unauthorized", 401)
		return
	}
	ws, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer ws.CloseNow()
	tr := &http2.Transport{ReadIdleTimeout: 20 * time.Second, PingTimeout: 10 * time.Second, WriteByteTimeout: 15 * time.Second}
	device, err := tr.NewClientConn(websocket.NetConn(r.Context(), ws, websocket.MessageBinary))
	if err != nil {
		return
	}
	defer device.Close()
	req, _ := http.NewRequestWithContext(r.Context(), "GET", "http://agent/internal/events", nil)
	req.Header.Set("Authorization", "Bearer "+key)
	resp, err := device.RoundTrip(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return
	}
	h.mu.Lock()
	if !h.allowedLocked(key) {
		h.mu.Unlock()
		return
	}
	h.deviceKey = key
	old := h.device
	h.device = device
	h.mu.Unlock()
	h.notify("state")
	if old != nil {
		old.Close()
	}
	defer func() {
		h.mu.Lock()
		if h.device == device {
			h.device = nil
			h.deviceKey = ""
			h.broadcast("state", private)
		}
		h.mu.Unlock()
	}()
	scanner := bufio.NewScanner(resp.Body)
	for scanner.Scan() {
		if scanner.Text() == "state" {
			h.notify("state")
		}
	}
}

func (h *hub) watchRelease(ctx context.Context, path string, channel string) {
	if path != "" {
		load := func() {
			h.loadRelease(path, channel)
			for _, target := range releaseTargets {
				h.loadRelease(filepath.Join(filepath.Dir(path), target+".json"), channel+"/"+target)
			}
		}
		load()
		go func() {
			ticker := time.NewTicker(2 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
					load()
				}
			}
		}()
	}
}
