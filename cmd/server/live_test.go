package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/net/http2"
)

func TestLiveEvents(t *testing.T) {
	h := newHub("agent-key")
	s := httptest.NewServer(http.HandlerFunc(h.events))
	defer s.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	_, r, err := websocket.Dial(ctx, s.URL, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"https://example.invalid"}}})
	if err == nil || r == nil || r.StatusCode != 403 {
		t.Fatal("cross-origin socket accepted")
	}
	ws, _, err := websocket.Dial(ctx, s.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.CloseNow()
	for _, event := range []string{"sync", "records", "state"} {
		if event != "sync" {
			h.notify(event)
		}
		_, msg, err := ws.Read(ctx)
		if err != nil || string(msg) != event {
			t.Fatalf("wanted %q got %q %v", event, msg, err)
		}
	}
}

func TestReleaseEvents(t *testing.T) {
	h := newHub("agent-key")
	s := httptest.NewServer(http.HandlerFunc(h.releases))
	defer s.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	file := t.TempDir() + "/latest.json"
	if err := os.WriteFile(file, []byte(`{"version":"1.0.0","secret":"private"}`), 0600); err != nil {
		t.Fatal(err)
	}
	h.loadRelease(file)
	ws, _, err := websocket.Dial(ctx, s.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.CloseNow()
	for _, want := range []string{"1.0.0", "1.0.1"} {
		if want == "1.0.1" {
			if err := os.WriteFile(file, []byte(`{"version":"1.0.1"}`), 0600); err != nil {
				t.Fatal(err)
			}
			h.loadRelease(file)
		}
		_, msg, err := ws.Read(ctx)
		if err != nil || string(msg) != want {
			t.Fatalf("version %s: %q %v", want, msg, err)
		}
	}
}

type rejectReplay struct{ t *testing.T }

func (x rejectReplay) RoundTrip(*http.Request) (*http.Response, error) {
	x.t.Error("in-flight command was retried through fallback")
	return nil, io.EOF
}

func TestAgentReconnect(t *testing.T) {
	h := newHub("agent-key")
	h.fallback = rejectReplay{t}
	s := httptest.NewServer(http.HandlerFunc(h.agent))
	defer s.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	_, res, err := websocket.Dial(ctx, s.URL, nil)
	if err == nil || res == nil || res.StatusCode != 401 {
		t.Fatal("missing auth accepted")
	}
	for range 2 {
		ws, _, err := websocket.Dial(ctx, s.URL, &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": {"Bearer agent-key"}}})
		if err != nil {
			t.Fatal(err)
		}
		go (&http2.Server{}).ServeConn(websocket.NetConn(ctx, ws, websocket.MessageBinary), &http2.ServeConnOpts{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "Bearer agent-key" || r.Header.Get("Cookie") != "" {
				t.Error("incorrect credentials")
			}
			if r.URL.Path == "/internal/events" {
				w.WriteHeader(200)
				w.(http.Flusher).Flush()
				<-r.Context().Done()
				return
			}
			if r.URL.Path == "/api/download" {
				ws.CloseNow()
				return
			}
			http.ServeContent(w, r, "sample.txt", time.Time{}, strings.NewReader("abcdef"))
		})})
		wait := func(online bool) {
			for h.connected() != online {
				select {
				case <-ctx.Done():
					t.Fatal("connection state")
				case <-time.After(10 * time.Millisecond):
				}
			}
		}
		wait(true)
		req, _ := http.NewRequestWithContext(ctx, "GET", "http://agent/api/file", nil)
		req.Header.Set("Authorization", "Bearer agent-key")
		req.Header.Set("Range", "bytes=1-3")
		resp, err := h.RoundTrip(req)
		if err != nil {
			t.Fatal(err)
		}
		b, err := io.ReadAll(resp.Body)
		resp.Body.Close()
		if err != nil || resp.StatusCode != 206 || string(b) != "bcd" {
			t.Fatal("range failed", err)
		}
		post, _ := http.NewRequestWithContext(ctx, "POST", "http://agent/api/download", nil)
		post.Header.Set("Authorization", "Bearer agent-key")
		if _, err := h.RoundTrip(post); err == nil {
			t.Fatal("unexpected success after disconnect")
		}
		wait(false)
	}
}

func TestIndependentReleaseChannels(t *testing.T) {
	personal, community := newHub(""), newHub("")
	personal.version = "0.1.7"
	community.version = "1.1.1"
	s := httptest.NewServer(releaseChannels(personal, community))
	defer s.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	for suffix, want := range map[string]string{"": "0.1.7", "?channel=community": "1.1.1", "?channel=unknown": ""} {
		ws, r, err := websocket.Dial(ctx, s.URL+"/ws/releases"+suffix, nil)
		if want == "" {
			if err == nil || r == nil || r.StatusCode != 404 {
				t.Fatal("unknown channel must not fall back")
			}
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		defer ws.CloseNow()
		_, v, err := ws.Read(ctx)
		if err != nil || string(v) != want {
			t.Fatalf("%s received %s: %v", suffix, v, err)
		}
	}
}
