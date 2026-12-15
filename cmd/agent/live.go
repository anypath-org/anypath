package main

import (
	"context"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/net/http2"
)

func endpoint(server string) (string, error) {
	u, err := url.Parse(server)
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return "", errors.New("invalid SERVER_URL")
	}
	switch {
	case u.Scheme == "https":
		u.Scheme = "wss"
	case u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"):
		u.Scheme = "ws"
	default:
		return "", errors.New("SERVER_URL requires HTTPS")
	}
	u.Path = "/ws/agent"
	return u.String(), nil
}

func connect(server, key string, handler http.Handler, ready func()) {
	paired := os.Getenv("ANYPATH_PAIR") == "1"
	connected := false
	deadline := time.Now().Add(5 * time.Minute)
	address, err := endpoint(server)
	if err != nil {
		log.Fatal(err)
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	if p := os.Getenv("ANYPATH_SERVER_PROXY"); p != "" {
		u, err := url.Parse(p)
		if err != nil || u.Scheme != "http" || u.Host == "" || u.User != nil {
			log.Fatal("invalid server proxy")
		}
		transport.Proxy = http.ProxyURL(u)
	}
	delay := time.Second
	for {
		start := time.Now()
		ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
		ws, response, err := websocket.Dial(ctx, address, &websocket.DialOptions{
			HTTPHeader: http.Header{"Authorization": {"Bearer " + key}},
			HTTPClient: &http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		})
		cancel()
		if err == nil {
			connected = true
			ready()
			log.Print("设备已连接")
			server := http2.Server{ReadIdleTimeout: 20 * time.Second, PingTimeout: 10 * time.Second, WriteByteTimeout: 15 * time.Second}
			server.ServeConn(websocket.NetConn(context.Background(), ws, websocket.MessageBinary), &http2.ServeConnOpts{Handler: handler})
			ws.CloseNow()
		}
		if paired && !connected {
			if time.Now().After(deadline) {
				return
			}
			time.Sleep(time.Second)
			continue
		}
		if paired && err != nil && response != nil && response.StatusCode == http.StatusUnauthorized {
			return
		}
		if time.Since(start) > time.Minute {
			delay = time.Second
		}
		log.Printf("设备连接中断，%v 后重试", delay)
		time.Sleep(delay)
		delay = min(30*time.Second, delay*2)
	}
}

// A single pending invalidation is enough. Do not block the rclone writer.
func (a *Agent) changed() {
	select {
	case a.changes <- struct{}{}:
	default:
	}
	if a.onChange != nil {
		a.onChange()
	}
}
func (a *Agent) events(w http.ResponseWriter, r *http.Request) {
	ctrl := http.NewResponseController(w)
	if ctrl.Flush() != nil {
		return
	}
	for {
		select {
		case <-r.Context().Done():
			return
		case <-a.changes:
			if _, err := io.WriteString(w, "state\n"); err != nil || ctrl.Flush() != nil {
				return
			}
			// Bound progress updates even on fast downloads.
			select {
			case <-r.Context().Done():
				return
			case <-time.After(500 * time.Millisecond):
			}
		}
	}
}
