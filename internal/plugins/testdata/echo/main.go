// Command echo is a native plugin program for tests. It serves /svc/echo/
// and /local/, echoing each request as JSON.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

func main() {
	data := os.Getenv("ANYPATH_DATA")
	if _, err := os.Stat(filepath.Join(data, "crash")); err == nil {
		os.Exit(1)
	}
	if len(os.Args) > 1 {
		fmt.Println("exec", os.Args[1:], data, "proxy="+os.Getenv("HTTPS_PROXY"))
		return
	}
	f, _ := os.OpenFile(filepath.Join(data, "starts"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	f.WriteString("x")
	f.Close()
	ln, err := net.Listen("tcp", os.Getenv("ANYPATH_LISTEN"))
	if err != nil {
		os.Exit(1)
	}
	fmt.Println(ln.Addr().String())
	token := os.Getenv("ANYPATH_TOKEN")
	http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-AnyPath-Token") != token {
			http.Error(w, "forbidden", 403)
			return
		}
		if r.URL.Path == "/local/exit" {
			os.Exit(2)
		}
		// Writes the body to standard output, where the host reads requests.
		if r.URL.Path == "/local/print" {
			io.Copy(os.Stdout, r.Body)
			return
		}
		if r.URL.Path == "/local/slow" {
			time.Sleep(3 * time.Second)
			return
		}
		if r.URL.Path == "/local/peers" {
			json.NewEncoder(w).Encode(map[string]string{"peers": os.Getenv("ANYPATH_PEERS"), "token": os.Getenv("ANYPATH_PEERS_TOKEN")})
			return
		}
		body, _ := io.ReadAll(r.Body)
		json.NewEncoder(w).Encode(map[string]any{
			"method": r.Method, "path": r.URL.Path, "query": r.URL.RawQuery,
			"peer": r.Header.Get("X-AnyPath-Peer"), "size": len(body), "body": string(body[:min(len(body), 64)]),
			"legacy": os.Getenv("ANYPATH_LEGACY_SHARES"), "data": data, "language": r.Header.Get("Accept-Language"),
			"proxies": []string{os.Getenv("HTTP_PROXY"), os.Getenv("HTTPS_PROXY"), os.Getenv("https_proxy"), os.Getenv("ALL_PROXY"), os.Getenv("NO_PROXY")},
		})
	}))
}
