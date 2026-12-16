package main

import (
	"net/http/httptest"
	"testing"
)

func TestSessionPort(t *testing.T) {
	for host, want := range map[string]string{"example.org": "session", "example.org:443": "session", "example.org:8443": "session_8443", "[::1]:9443": "session_9443"} {
		req := httptest.NewRequest("GET", "https://"+host+"/", nil)
		if got := sessionName(req); got != want {
			t.Errorf("session for %s = %q, want %q", host, got, want)
		}
	}
}
