package mesh

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"net"
	"net/http"
	"net/http/httputil"
	"regexp"
	"strconv"
	"strings"
	"time"
)

func randomToken() string {
	b := make([]byte, 32)
	rand.Read(b)
	return hex.EncodeToString(b)
}

var deviceID = regexp.MustCompile(`^[a-f0-9]{32}$`)

// meshDial is how long a direct or relayed private network connection may
// take before the proxy falls back to the account server.
var meshDial = 3 * time.Second

// proxyHandler serves http://127.0.0.1:port/d/{device}/{service}/{path}?t=token
// with GET, HEAD, PUT, POST and DELETE. The token is generated per process
// and handed only to the shell, so other local programs and web pages
// cannot use the proxy.
func (n *Node) proxyHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Expose-Headers", "X-AnyPath-Route, Content-Range, Content-Length, Content-Type, ETag, Last-Modified")
		if r.Method == "OPTIONS" {
			w.Header().Set("Access-Control-Allow-Headers", "Range, Content-Type, If-Match, If-None-Match, X-AnyPath-Token")
			w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, PUT, POST, DELETE")
			w.WriteHeader(204)
			return
		}
		if peer, ok := strings.CutPrefix(r.URL.Path, "/net/"); ok {
			// A connection check needs the token like any other request.
			if !n.tokenAllowed(r) {
				http.Error(w, "forbidden", 403)
				return
			}
			if !deviceID.MatchString(peer) {
				http.Error(w, "not found", 404)
				return
			}
			if r.Method != "GET" {
				http.Error(w, "method not allowed", 405)
				return
			}
			writeJSON(w, n.diagnose(r.Context(), peer))
			return
		}
		if r.URL.Query().Has("p") {
			// A play address: one file, read-only, until it expires.
			if !n.playAllowed(r) {
				http.Error(w, "forbidden", 403)
				return
			}
		} else if !n.tokenAllowed(r) {
			http.Error(w, "forbidden", 403)
			return
		}
		switch r.Method {
		case "GET", "HEAD", "PUT", "POST", "DELETE":
		default:
			http.Error(w, "method not allowed", 405)
			return
		}
		if r.ContentLength > MaxBody {
			http.Error(w, "请求体过大", 413)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, MaxBody)
		rest, ok := strings.CutPrefix(r.URL.EscapedPath(), "/d/")
		id, svc, _ := strings.Cut(rest, "/")
		if !ok || !deviceID.MatchString(id) || svc == "" {
			http.Error(w, "not found", 404)
			return
		}
		q := r.URL.Query()
		q.Del("t")
		q.Del("p")
		out := r.Clone(r.Context())
		out.URL.RawQuery = q.Encode()
		out.Header.Del("X-AnyPath-Token")
		out.Header.Del("Cookie")
		out.Header.Del("Authorization")
		out.Header.Del("Origin")
		out.Header.Del("Referer")
		out.Header.Del(PeerHeader)
		if id == n.cred.ID {
			out.Header.Set(PeerHeader, n.cred.ID)
			out.URL.Path = "/svc/" + strings.TrimPrefix(unescape(svc), "/")
			out.URL.RawPath = ""
			w.Header().Set("X-AnyPath-Route", "local")
			n.services.ServeHTTP(w, out)
			return
		}
		// Try the private network first, then the account server.
		ctx, cancel := context.WithTimeout(r.Context(), meshDial)
		conn, err := n.dialPeer(ctx, id)
		cancel()
		if err == nil {
			p := &httputil.ReverseProxy{
				// Labelled once the peer answered: a new session starts on
				// the relay while direct paths are tried.
				ModifyResponse: func(resp *http.Response) error {
					resp.Header.Set("X-AnyPath-Route", n.route(r.Context(), id))
					return nil
				},
				Rewrite: func(pr *httputil.ProxyRequest) {
					pr.Out.URL.Scheme = "http"
					pr.Out.URL.Host = "peer"
					pr.Out.URL.Path = "/svc/" + unescape(svc)
					pr.Out.URL.RawPath = "/svc/" + svc
					pr.Out.Host = "peer"
				},
				Transport: &http.Transport{
					DialContext:           func(context.Context, string, string) (net.Conn, error) { return conn, nil },
					ResponseHeaderTimeout: 30 * time.Second,
					MaxIdleConns:          1,
					DisableKeepAlives:     true,
				},
				ErrorHandler: func(w http.ResponseWriter, r *http.Request, e error) { http.Error(w, "设备无法访问", 502) },
			}
			p.ServeHTTP(w, out)
			return
		}
		w.Header().Set("X-AnyPath-Route", "server")
		target := *n.server
		p := &httputil.ReverseProxy{
			Rewrite: func(pr *httputil.ProxyRequest) {
				pr.Out.URL.Scheme = target.Scheme
				pr.Out.URL.Host = target.Host
				pr.Out.URL.Path = "/api/devices/" + id + "/svc/" + unescape(svc)
				pr.Out.URL.RawPath = "/api/devices/" + id + "/svc/" + svc
				pr.Out.Host = target.Host
				pr.Out.Header.Set("Authorization", "Bearer "+n.cred.Credential)
			},
			Transport: n.client.Transport,
			ErrorHandler: func(w http.ResponseWriter, r *http.Request, e error) {
				http.Error(w, "设备未连接", 502)
			},
		}
		p.ServeHTTP(w, out)
	})
}

// PlayLifetime is the longest a play address stays valid.
const PlayLifetime = 12 * time.Hour

// PlaySignature signs a play address for the decoded proxy path
// /d/{device}/{service}/{path} with the proxy token. The shell issues these
// so players outside AnyPath can read one file without the token
// (openspec remote-playback).
func PlaySignature(token, path string, expiry int64) string {
	m := hmac.New(sha256.New, []byte(token))
	fmt.Fprintf(m, "GET\n%s\n%d", path, expiry)
	return hex.EncodeToString(m.Sum(nil))
}

// tokenAllowed checks the proxy token in ?t= or X-AnyPath-Token.
func (n *Node) tokenAllowed(r *http.Request) bool {
	token := r.URL.Query().Get("t")
	if token == "" {
		token = r.Header.Get("X-AnyPath-Token")
	}
	return subtle.ConstantTimeCompare([]byte(token), []byte(n.token)) == 1
}

// playAllowed checks ?p=<expiry>.<signature>: a read of the signed path,
// no other query, not expired and not issued for longer than PlayLifetime.
func (n *Node) playAllowed(r *http.Request) bool {
	q := r.URL.Query()
	if len(q) != 1 || len(q["p"]) != 1 || (r.Method != "GET" && r.Method != "HEAD") {
		return false
	}
	at, sig, ok := strings.Cut(q.Get("p"), ".")
	expiry, err := strconv.ParseInt(at, 10, 64)
	now := time.Now().Unix()
	if !ok || err != nil || expiry < now || expiry > now+int64(PlayLifetime/time.Second)+60 {
		return false
	}
	want := PlaySignature(n.token, r.URL.Path, expiry)
	return subtle.ConstantTimeCompare([]byte(sig), []byte(want)) == 1
}

func unescape(p string) string {
	r, err := http.NewRequest("GET", "http://x/"+p, nil)
	if err != nil {
		return p
	}
	return strings.TrimPrefix(r.URL.Path, "/")
}
