package mesh

import (
	"context"
	"io"
	"net/http"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/net/http2"
)

// tunnel keeps the device connected to the account server. The server sends
// HTTP/2 requests over the WebSocket: /internal/events for liveness and
// /svc/... when another device or the web client reaches this device
// through the server.
func (n *Node) tunnel(ctx context.Context, revoked func()) {
	address := *n.server
	if address.Scheme == "https" {
		address.Scheme = "wss"
	} else {
		address.Scheme = "ws"
	}
	address.Path = "/ws/agent"
	handler := http.NewServeMux()
	handler.HandleFunc("/internal/events", func(w http.ResponseWriter, r *http.Request) {
		ctrl := http.NewResponseController(w)
		if ctrl.Flush() != nil {
			return
		}
		<-r.Context().Done()
	})
	handler.Handle("/svc/", n.services)
	delay := time.Second
	header := http.Header{"Authorization": {"Bearer " + n.cred.Credential}}
	if n.cfg.Platform != "" {
		header.Set("X-AnyPath-Platform", n.cfg.Platform)
	}
	for ctx.Err() == nil {
		start := time.Now()
		dial, cancel := context.WithTimeout(ctx, 15*time.Second)
		ws, resp, err := websocket.Dial(dial, address.String(), &websocket.DialOptions{
			HTTPHeader: header,
			HTTPClient: &http.Client{Transport: n.client.Transport, CheckRedirect: n.client.CheckRedirect},
		})
		cancel()
		if err == nil {
			n.logf("已连接账号服务器")
			srv := http2.Server{ReadIdleTimeout: 20 * time.Second, PingTimeout: 10 * time.Second, WriteByteTimeout: 15 * time.Second}
			conn := websocket.NetConn(ctx, ws, websocket.MessageBinary)
			go func() { <-ctx.Done(); conn.Close() }()
			srv.ServeConn(conn, &http2.ServeConnOpts{Context: ctx, Handler: handler})
			ws.CloseNow()
		} else if resp != nil {
			io.Copy(io.Discard, resp.Body)
			if resp.StatusCode == http.StatusUnauthorized {
				revoked()
				return
			}
		}
		if time.Since(start) > time.Minute {
			delay = time.Second
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(delay):
		}
		delay = min(30*time.Second, delay*2)
	}
}
