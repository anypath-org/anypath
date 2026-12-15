package main

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestWorkspaces(t *testing.T) {
	var profiles []workspace
	for _, h := range []string{"a", "b"} {
		profiles = append(profiles, workspace{Host: h + ".example.org", Username: h, PasswordHash: strings.Repeat("00", 16) + ":" + strings.Repeat("00", 32), AdminKey: strings.Repeat(h+"1", 20)})
	}
	t.Setenv("WINDOWS_MANIFEST", "")
	router, err := platform(profiles)
	if err != nil {
		t.Fatal(err)
	}
	defer router.Close()
	request := func(i int, method, path, token string) int {
		req := httptest.NewRequest(method, "https://"+profiles[i].Host+path, strings.NewReader(`{"value":42}`))
		req.AddCookie(&http.Cookie{Name: "session", Value: token})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w.Code
	}
	session := func(i int) string {
		p := profiles[i]
		a, _ := newAdmin(p.Username, p.PasswordHash, p.AdminKey)
		return sign(a.sessionKey, strconv.FormatInt(time.Now().Unix()+60, 10))
	}
	if c := request(0, "GET", "/api/session", session(0)); c != 204 {
		t.Fatal(c)
	}
	if c := request(1, "GET", "/api/session", session(0)); c != 401 {
		t.Fatal("session of another host accepted", c)
	}
	// Records, downloads and device pairing were removed with their plugins.
	for _, path := range []string{"/api/records/news", "/api/download", "/api/refresh", "/api/device/pair"} {
		if c := request(0, "POST", path, session(0)); c != 405 && c != 404 {
			t.Fatal(path, c)
		}
	}
	unknown := httptest.NewRecorder()
	router.ServeHTTP(unknown, httptest.NewRequest("GET", "https://unknown.example.org/api/session", nil))
	if unknown.Code != 404 {
		t.Fatal(unknown.Code)
	}
	profiles[1].AdminKey = profiles[0].AdminKey
	if _, err := platform(profiles); err == nil {
		t.Fatal("shared secrets")
	}
}
