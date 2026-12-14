package main

import (
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestPairingBoundary(t *testing.T) {
	h := newHub("static")
	secret := strings.Repeat("k", 64)
	hash := fmt.Sprintf("%x", sha256.Sum256([]byte(secret)))
	if h.allows(secret) {
		t.Fatal("unpaired")
	}
	h.authorize(hash, "session", time.Now().Add(time.Minute))
	if !h.allows(secret) || h.allows(hash) || !h.allows("static") || newHub("other").allows(secret) {
		t.Fatal("scope")
	}
	h.revoke("other")
	if !h.allows(secret) {
		t.Fatal("wrong session revoked")
	}
	h.revoke("session")
	if h.allows(secret) {
		t.Fatal("logout")
	}
	h.authorize(hash, "session", time.Now().Add(50*time.Millisecond))
	h.extend("other", time.Now().Add(time.Hour))
	h.extend("session", time.Now().Add(time.Hour))
	time.Sleep(100 * time.Millisecond)
	if !h.allows(secret) {
		t.Fatal("extended grant expired")
	}
	h.authorize(hash, "s", time.Now().Add(-time.Second))
	if h.allows(secret) {
		t.Fatal("expired")
	}
}
func TestPairFlow(t *testing.T) {
	p := workspace{SQLite: filepath.Join(t.TempDir(), "db"), Username: "sample", PasswordHash: strings.Repeat("01", 16) + ":" + strings.Repeat("01", 32), AgentKey: strings.Repeat("c", 40), WriteKey: strings.Repeat("a", 40), AdminKey: strings.Repeat("b", 40)}
	router, err := platform([]workspace{p})
	if err != nil {
		t.Fatal(err)
	}
	defer router.Close()
	a, _ := newAdmin(p.Username, p.PasswordHash, p.AdminKey)
	session := sign(a.sessionKey, strconv.FormatInt(time.Now().Unix()+60, 10))
	for _, tc := range []struct {
		key, challenge string
		want           int
	}{{"", "", 401}, {p.WriteKey, "", 401}, {session, "bad", 400}, {session, strings.Repeat("a", 64), 204}} {
		req := httptest.NewRequest("POST", "https://test/api/device/pair", strings.NewReader(`{"challenge":"`+tc.challenge+`"}`))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(&http.Cookie{Name: "session", Value: tc.key})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != tc.want || w.Code == 204 && w.Body.Len() != 0 {
			t.Fatal(w.Code)
		}
	}
}
