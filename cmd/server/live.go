package main

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"regexp"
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
	watchers  map[chan string]bool
	version   string
}

func newHub(key string) *hub {
	return &hub{key: key, watchers: make(map[chan string]bool), fallback: &http.Transport{ResponseHeaderTimeout: 15 * time.Second}}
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
	h.broadcast(event, false)
}
func (h *hub) broadcast(event string, public bool) {
	for q, releases := range h.watchers {
		if releases != public {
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

var versionPattern = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+$`)

func (h *hub) loadRelease(path string) {
	var m struct{ Version string }
	b, err := os.ReadFile(path)
	if err != nil || json.Unmarshal(b, &m) != nil || !versionPattern.MatchString(m.Version) {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if m.Version != h.version {
		h.version = m.Version
		h.broadcast(m.Version, true)
	}
}
func (h *hub) events(w http.ResponseWriter, r *http.Request)   { h.subscribe(w, r, false) }
func (h *hub) releases(w http.ResponseWriter, r *http.Request) { h.subscribe(w, r, true) }
func (h *hub) subscribe(w http.ResponseWriter, r *http.Request, public bool) {
	ws, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer ws.CloseNow()
	ctx := ws.CloseRead(r.Context())
	q := make(chan string, 1)
	h.mu.Lock()
	h.watchers[q] = public
	if !public {
		q <- "sync"
	} else if h.version != "" {
		q <- h.version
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
			h.broadcast("state", false)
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

func (h *hub) watchRelease(ctx context.Context, path string) {
	if path != "" {
		h.loadRelease(path)
		go func() {
			ticker := time.NewTicker(2 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
					h.loadRelease(path)
				}
			}
		}()
	}
}

// Never turn a client-supplied channel into a filesystem path.
func releaseChannels(personal, community *hub) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Query().Get("channel") {
		case "":
			personal.releases(w, r)
		case "community":
			community.releases(w, r)
		default:
			http.NotFound(w, r)
		}
	}
}
