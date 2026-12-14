package main

import (
	"anypath/internal/config"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"golang.org/x/net/http2"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Each workspace owns one ephemeral grant. The web client handles only the
// public challenge. The client proving possession must open the device socket.
type grant struct {
	challenge string
	owner     [32]byte
	until     time.Time
	timer     *time.Timer
}

func (h *hub) allowedLocked(key string) bool {
	if config.Match(h.key, key) {
		return true
	}
	return h.grant != nil && time.Now().Before(h.grant.until) && len(key) == 64 && config.Match(h.grant.challenge, fmt.Sprintf("%x", sha256.Sum256([]byte(key))))
}
func (h *hub) allows(key string) bool { h.mu.Lock(); defer h.mu.Unlock(); return h.allowedLocked(key) }
func (h *hub) clearLocked() *http2.ClientConn {
	if h.grant == nil {
		return nil
	}
	h.grant.timer.Stop()
	h.grant = nil
	if h.device == nil || h.deviceKey == h.key {
		return nil
	}
	old := h.device
	h.device = nil
	h.deviceKey = ""
	h.broadcast("state", private)
	return old
}
func (h *hub) authorize(challenge, session string, until time.Time) {
	owner := sha256.Sum256([]byte(session))
	h.mu.Lock()
	if h.grant != nil && h.grant.challenge == challenge && h.grant.owner == owner {
		h.mu.Unlock()
		return
	}
	old := h.clearLocked()
	g := &grant{challenge: challenge, owner: owner, until: until}
	h.grant = g
	g.timer = time.AfterFunc(time.Until(until), func() {
		h.mu.Lock()
		var conn *http2.ClientConn
		if h.grant == g {
			conn = h.clearLocked()
		}
		h.mu.Unlock()
		if conn != nil {
			conn.Close()
		}
	})
	h.mu.Unlock()
	if old != nil {
		old.Close()
	}
}
func (h *hub) revoke(session string) {
	h.mu.Lock()
	var conn *http2.ClientConn
	if h.grant != nil && h.grant.owner == sha256.Sum256([]byte(session)) {
		conn = h.clearLocked()
	}
	h.mu.Unlock()
	if conn != nil {
		conn.Close()
	}
}

var challengePattern = regexp.MustCompile("^[a-f0-9]{64}$")

// readChallenge parses a pairing request and replies 400 when it is invalid.
func readChallenge(w http.ResponseWriter, r *http.Request) (string, bool) {
	var body struct{ Challenge string }
	if r.Header.Get("Content-Type") != "application/json" || json.NewDecoder(http.MaxBytesReader(w, r.Body, 256)).Decode(&body) != nil || !challengePattern.MatchString(body.Challenge) {
		http.Error(w, "配对请求无效", 400)
		return "", false
	}
	return body.Challenge, true
}

func (h *hub) pair(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie(sessionName(r))
	if err != nil {
		http.Error(w, "配对请求无效", 400)
		return
	}
	challenge, ok := readChallenge(w, r)
	if !ok {
		return
	}
	exp, _, _ := strings.Cut(cookie.Value, ".")
	seconds, _ := strconv.ParseInt(exp, 10, 64)
	h.authorize(challenge, cookie.Value, time.Unix(seconds, 0))
	w.WriteHeader(204)
}

// extend moves the expiry of a grant owned by session.
func (h *hub) extend(session string, until time.Time) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if g := h.grant; g != nil && g.owner == sha256.Sum256([]byte(session)) && until.After(g.until) {
		g.until = until
		g.timer.Reset(time.Until(until))
	}
}

// reset drops the pairing grant and disconnects a paired device.
func (h *hub) reset() {
	h.mu.Lock()
	conn := h.clearLocked()
	h.mu.Unlock()
	if conn != nil {
		conn.Close()
	}
}

// idle reports whether nothing depends on this hub's state.
func (h *hub) idle() bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.device == nil && h.grant == nil && len(h.watchers) == 0
}
