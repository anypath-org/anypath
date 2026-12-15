package main

import (
	"anypath/internal/config"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func sign(key, expiry string) string {
	m := hmac.New(sha256.New, []byte(key))
	m.Write([]byte("session:" + expiry))
	return expiry + "." + hex.EncodeToString(m.Sum(nil))
}
func main() {
	var handler http.Handler
	if cfg, on, err := accountSettings(); err != nil {
		log.Fatal(err)
	} else if on {
		svc, err := newAccounts(cfg)
		if err != nil {
			log.Fatal(err)
		}
		handler = svc
	} else {
		profiles, err := loadWorkspaces()
		if err != nil {
			log.Fatal(err)
		}
		if handler, err = platform(profiles); err != nil {
			log.Fatal(err)
		}
	}
	s := http.Server{Addr: config.Get("LISTEN", "127.0.0.1:8080"), Handler: http.NewCrossOriginProtection().Handler(handler), ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(s.ListenAndServe())
}

func newWorkspace(ctx context.Context, profile workspace) (http.Handler, error) {
	live := newHub()
	live.watchRelease(ctx, config.Get("WINDOWS_MANIFEST", ""), stable)
	live.watchRelease(ctx, config.Get("WINDOWS_BETA_MANIFEST", ""), beta)
	mux := http.NewServeMux()
	account, err := newAdmin(profile.Username, profile.PasswordHash, profile.AdminKey)
	if err != nil {
		return nil, err
	}
	mux.HandleFunc("GET /workspace/info", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Write([]byte(`{"application":"anypath","pairing":1}`))
	})
	mux.HandleFunc("GET /api/session", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	mux.HandleFunc("GET /api/events", live.events)
	live.releaseRoutes(mux)
	mux.HandleFunc("POST /api/login", account.login)
	mux.HandleFunc("POST /api/logout", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: sessionName(r), Path: "/", MaxAge: -1, HttpOnly: true})
	})
	mux.Handle("GET /", http.FileServer(http.Dir(config.Get("WEB_DIR", "web/dist"))))
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Cache-Control", "no-store")
			if r.URL.Path != "/api/login" {
				c, err := r.Cookie(sessionName(r))
				if err != nil {
					http.Error(w, "请登录", 401)
					return
				}
				exp, _, _ := strings.Cut(c.Value, ".")
				t, _ := strconv.ParseInt(exp, 10, 64)
				if t <= time.Now().Unix() || !config.Match(c.Value, sign(account.sessionKey, exp)) {
					http.Error(w, "请重新登录", 401)
					return
				}
				if r.URL.Path == "/api/events" {
					ctx, cancel := context.WithDeadline(r.Context(), time.Unix(t, 0))
					defer cancel()
					r = r.WithContext(ctx)
				}
			}
		}
		mux.ServeHTTP(w, r)
	})
	return handler, nil
}
