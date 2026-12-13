package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAdminLogin(t *testing.T) {
	const digest = "30313233343536373839616263646566:91647fd4167ba0b93dd3dbbf8fc211c748e36133c07306ef8c67ad097ea67808"
	const key = "test-signing-key"
	a, err := newAdmin("tester", digest, key)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		body string
		want int
	}{
		{`{"username":"tester","password":"test-only"}`, 200},
		{`{"username":"other","password":"test-only"}`, 401},
		{`{"username":"tester","password":"wrong"}`, 401},
		{"", 401},
	} {
		req := httptest.NewRequest("POST", "/api/login", strings.NewReader(tc.body))
		if tc.body == "" {
			req.Header.Set("Authorization", "Bearer "+key)
		}
		w := httptest.NewRecorder()
		a.login(w, req)
		if w.Code != tc.want || (w.Header().Get("Set-Cookie") != "") != (tc.want == 200) {
			t.Fatalf("unexpected login status %d", w.Code)
		}
	}
	for _, value := range []string{"", ":", "bad", digest[:40]} {
		if _, err := newAdmin("tester", value, key); err == nil {
			t.Fatal("invalid digest accepted")
		}
	}
	other, _ := newAdmin("other", digest, key)
	changed, _ := newAdmin("tester", digest[:33]+strings.Repeat("a", 64), key)
	if a.sessionKey == key || a.sessionKey == other.sessionKey || a.sessionKey == changed.sessionKey {
		t.Fatal("old session still valid")
	}
}

func TestWorkspaceSessionPort(t *testing.T) {
	for host, want := range map[string]string{"example.org": "session", "example.org:443": "session", "example.org:8443": "session_8443", "[::1]:9443": "session_9443"} {
		req := httptest.NewRequest("GET", "https://"+host+"/", nil)
		if got := sessionName(req); got != want {
			t.Errorf("session for %s = %q, want %q", host, got, want)
		}
	}
}
