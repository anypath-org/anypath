package main

import "testing"

func TestDeviceEndpoint(t *testing.T) {
	for _, url := range []string{"http://example.org", "ws://example.org", "https://user@host", "https://host/?query", "https://host/path"} {
		if _, err := endpoint(url); err == nil {
			t.Fatal("accepted", url)
		}
	}
	for input, want := range map[string]string{"https://example.org/": "wss://example.org/ws/agent", "http://127.0.0.1:8080": "ws://127.0.0.1:8080/ws/agent"} {
		if got, err := endpoint(input); err != nil || got != want {
			t.Fatal(input, got, err)
		}
	}
}
