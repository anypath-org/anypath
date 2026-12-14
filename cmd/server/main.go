package main

import (
	"anypath/internal/config"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"

	"encoding/hex"
	"encoding/json"
	_ "github.com/lib/pq"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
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

func newWorkspace(ctx context.Context, profile workspace, db *sql.DB, read string) (http.Handler, error) {
	admin, writer, agent := profile.AdminKey, profile.WriteKey, profile.AgentKey
	if profile.AgentURL == "" {
		profile.AgentURL = "http://127.0.0.1:8091"
	}
	target, err := url.Parse(profile.AgentURL)
	if err != nil {
		return nil, err
	}
	live := newHub(agent)
	live.watchRelease(ctx, config.Get("WINDOWS_MANIFEST", ""), stable)
	live.watchRelease(ctx, config.Get("WINDOWS_BETA_MANIFEST", ""), beta)
	proxy := &httputil.ReverseProxy{Rewrite: func(p *httputil.ProxyRequest) {
		p.SetURL(target)
		p.Out.Header.Del("Cookie")
		p.Out.Header.Set("Authorization", "Bearer "+agent)
	}, Transport: live, ErrorHandler: func(w http.ResponseWriter, r *http.Request, e error) { http.Error(w, "Windows 设备未连接", 503) }}
	mux := http.NewServeMux()
	account, err := newAdmin(profile.Username, profile.PasswordHash, admin)
	if err != nil {
		return nil, err
	}
	mux.HandleFunc("GET /workspace/info", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Write([]byte(`{"application":"anypath","pairing":1}`))
	})
	mux.HandleFunc("POST /api/device/pair", live.pair)
	mux.HandleFunc("GET /api/session", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	mux.HandleFunc("GET /api/events", live.events)
	mux.HandleFunc("GET /ws/agent", live.agent)
	mux.HandleFunc("GET /ws/releases", live.releases)
	mux.HandleFunc("GET /ws/releases/beta", live.betaReleases)
	mux.HandleFunc("POST /api/login", account.login)
	mux.HandleFunc("POST /api/logout", func(w http.ResponseWriter, r *http.Request) {
		if cookie, err := r.Cookie(sessionName(r)); err == nil {
			live.revoke(cookie.Value)
		}
		http.SetCookie(w, &http.Cookie{Name: sessionName(r), Path: "/", MaxAge: -1, HttpOnly: true})
	})
	mux.HandleFunc("POST /api/records/{dataset}", func(w http.ResponseWriter, r *http.Request) {
		if !config.Match(r.Header.Get("Authorization"), "Bearer "+writer) {
			http.Error(w, "unauthorized", 401)
			return
		}
		name := r.PathValue("dataset")
		var data map[string]any
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
		dec.UseNumber()
		if len(name) > 128 || dec.Decode(&data) != nil || len(data) == 0 {
			http.Error(w, "invalid record", 400)
			return
		}
		raw, _ := json.Marshal(data)
		if _, err := db.ExecContext(r.Context(), "INSERT INTO records(dataset,data) VALUES($1,$2)", name, string(raw)); err != nil {
			http.Error(w, "write failed", 500)
			return
		}
		live.notify("records")
		w.WriteHeader(201)
	})
	mux.HandleFunc("GET /api/records", func(w http.ResponseWriter, r *http.Request) {
		var raw []byte
		err := db.QueryRowContext(r.Context(), read).Scan(&raw)
		if err != nil {
			http.Error(w, "read failed", 500)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(raw)
	})
	for _, p := range []string{"GET /api/state", "POST /api/download", "POST /api/refresh", "GET /api/file"} {
		mux.HandleFunc(p, func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/api/state" && !live.connected() {
				w.Header().Set("X-AnyPath-Transport", "poll")
			}
			proxy.ServeHTTP(w, r)
		})
	}
	mux.Handle("GET /", http.FileServer(http.Dir(config.Get("WEB_DIR", "web/dist"))))
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Cache-Control", "no-store")
			if r.URL.Path != "/api/login" && !(r.Method == "POST" && strings.HasPrefix(r.URL.Path, "/api/records/")) {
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
