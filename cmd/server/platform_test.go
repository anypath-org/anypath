package main

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestWorkspaces(t *testing.T) {
	var profiles []workspace
	for _, h := range []string{"a", "b"} {
		profiles = append(profiles, workspace{Host: h + ".example.org", SQLite: filepath.Join(t.TempDir(), "data.db"), Username: h, PasswordHash: strings.Repeat("00", 16) + ":" + strings.Repeat("00", 32), AdminKey: strings.Repeat(h+"1", 20), WriteKey: strings.Repeat(h+"2", 20), AgentKey: strings.Repeat(h+"3", 20)})
	}
	t.Setenv("WINDOWS_MANIFEST", "")
	router, err := platform(profiles)
	if err != nil {
		t.Fatal(err)
	}
	defer router.Close()
	request := func(i int, method, path, token string) (int, string) {
		req := httptest.NewRequest(method, "https://"+profiles[i].Host+path, strings.NewReader(`{"value":42}`))
		req.Header.Set("Authorization", "Bearer "+token)
		req.AddCookie(&http.Cookie{Name: "session", Value: token})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w.Code, w.Body.String()
	}
	session := func(i int) string {
		p := profiles[i]
		a, _ := newAdmin(p.Username, p.PasswordHash, p.AdminKey)
		return sign(a.sessionKey, strconv.FormatInt(time.Now().Unix()+60, 10))
	}
	if c, _ := request(0, "POST", "/api/records/news", profiles[0].WriteKey); c != 201 {
		t.Fatal(c)
	}
	if c, _ := request(1, "POST", "/api/records/news", profiles[0].WriteKey); c != 401 {
		t.Fatal(c)
	}
	if c, _ := request(1, "GET", "/api/records", session(0)); c != 401 {
		t.Fatal(c)
	}
	if c, s := request(0, "GET", "/api/records", session(0)); c != 200 || !strings.Contains(s, `"data":{"value":42}`) {
		t.Fatal(c, s)
	}
	if c, s := request(1, "GET", "/api/records", session(1)); c != 200 || strings.TrimSpace(s) != "[]" {
		t.Fatal(c, s)
	}
	unknown := httptest.NewRecorder()
	router.ServeHTTP(unknown, httptest.NewRequest("GET", "https://unknown.example.org/api/state", nil))
	if unknown.Code != 404 {
		t.Fatal(unknown.Code)
	}
	profiles[1].AgentKey = profiles[0].WriteKey
	if _, err := platform(profiles); err == nil {
		t.Fatal("shared secrets")
	}
}
