package main

import (
	"anypath/internal/config"
	"context"
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/mail"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"golang.org/x/net/http2"
)

// Account mode: open registration with e-mail codes, one space per account.
// It replaces the host-routed workspaces and their static keys entirely.
// See docs/decisions/0008-official-accounts.md.

const (
	sessionTTL  = 30 * 24 * time.Hour
	cookieTTL   = 400 * 24 * time.Hour // browser maximum; the server decides expiry
	codeTTL     = 10 * time.Minute
	codeTries   = 5
	tenantIdle  = 30 * time.Minute
	pbkdf2Iters = 600000
)

type accountConfig struct {
	Database     string
	Mail         mailer
	Secure       bool
	IPHeader     string
	Web          http.Handler
	Stable, Beta string
	// Private network (nil when disabled) and relay limits.
	Mesh         meshControl
	MeshURL      string
	RelayRate    int64 // bytes per second per account, 0 = unlimited
	RelayMonthly int64 // bytes per month per account, 0 = unlimited
}

// accountSettings reads account mode from the environment. It reports false
// when ACCOUNTS_DATABASE is unset.
func accountSettings() (accountConfig, bool, error) {
	db := os.Getenv("ACCOUNTS_DATABASE")
	if db == "" {
		return accountConfig{}, false, nil
	}
	for _, k := range []string{"WORKSPACES_FILE", "ADMIN_USERNAME", "ADMIN_PASSWORD_HASH", "ADMIN_KEY", "WRITE_KEY", "AGENT_KEY", "AGENT_URL", "SQLITE_PATH", "DATABASE_URL"} {
		if os.Getenv(k) != "" {
			return accountConfig{}, false, fmt.Errorf("ACCOUNTS_DATABASE cannot be combined with %s", k)
		}
	}
	password := os.Getenv("SMTP_PASSWORD")
	if file := os.Getenv("SMTP_PASSWORD_FILE"); file != "" {
		b, err := os.ReadFile(file)
		if err != nil {
			return accountConfig{}, false, err
		}
		password = strings.TrimSpace(string(b))
	}
	m, err := newSMTPMailer(os.Getenv("SMTP_HOST"), os.Getenv("SMTP_PORT"), os.Getenv("SMTP_USERNAME"), password, os.Getenv("MAIL_FROM"))
	if err != nil {
		return accountConfig{}, false, err
	}
	mesh, meshURL, err := meshSettings()
	if err != nil {
		return accountConfig{}, false, err
	}
	rate, err := strconv.ParseInt(config.Get("RELAY_RATE", "262144"), 10, 64)
	if err != nil || rate < 0 {
		return accountConfig{}, false, errors.New("RELAY_RATE must be bytes per second")
	}
	monthly, err := strconv.ParseInt(config.Get("RELAY_MONTHLY", "21474836480"), 10, 64)
	if err != nil || monthly < 0 {
		return accountConfig{}, false, errors.New("RELAY_MONTHLY must be bytes")
	}
	return accountConfig{
		Mesh: mesh, MeshURL: meshURL, RelayRate: rate, RelayMonthly: monthly,
		Database: db, Mail: m, Secure: config.Get("LOCAL_HTTP", "") != "1",
		IPHeader: os.Getenv("CLIENT_IP_HEADER"),
		Web:      http.FileServer(http.Dir(config.Get("WEB_DIR", "web/dist"))),
		Stable:   os.Getenv("WINDOWS_MANIFEST"), Beta: os.Getenv("WINDOWS_BETA_MANIFEST"),
	}, true, nil
}

type tenant struct {
	hub     *hub
	proxy   http.Handler
	used    time.Time
	devices deviceConns
}

type accounts struct {
	db       *sql.DB
	mail     mailer
	secure   bool
	ipHeader string
	now      func() time.Time
	limits   *limiter
	slots    chan struct{}
	dummy    string
	releases *hub
	stop     context.CancelFunc
	mux      *http.ServeMux

	mesh         meshControl
	meshURL      string
	relayRate    int64
	relayMonthly int64
	rateMu       sync.Mutex
	rateNext     map[string]time.Time

	mu      sync.Mutex
	tenants map[string]*tenant
	devices map[string]string // pairing challenge -> account
	paired  map[string]string // account -> pairing challenge
}

var schema = []string{
	"CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL, created INTEGER NOT NULL)",
	"CREATE TABLE IF NOT EXISTS codes(email TEXT NOT NULL, purpose TEXT NOT NULL, digest TEXT NOT NULL, expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(email, purpose))",
	"CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, account TEXT NOT NULL, expires INTEGER NOT NULL)",
	"CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account)",
	"CREATE TABLE IF NOT EXISTS write_keys(account TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, created INTEGER NOT NULL)",
	"CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY, account TEXT NOT NULL, dataset TEXT NOT NULL, data TEXT NOT NULL, created TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))",
	"CREATE INDEX IF NOT EXISTS records_account ON records(account, id)",
	"CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, account TEXT NOT NULL, name TEXT NOT NULL, platform TEXT NOT NULL, digest TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, seen INTEGER NOT NULL)",
	"CREATE INDEX IF NOT EXISTS devices_account ON devices(account)",
	"CREATE TABLE IF NOT EXISTS downloaders(account TEXT PRIMARY KEY, device TEXT NOT NULL)",
	"CREATE TABLE IF NOT EXISTS relay_usage(account TEXT NOT NULL, month TEXT NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY(account, month))",
}

func newAccounts(cfg accountConfig) (*accounts, error) {
	if cfg.Mail == nil || cfg.Web == nil {
		return nil, errors.New("account mode requires a mailer and web files")
	}
	path, err := filepath.Abs(cfg.Database)
	if err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	f.Close()
	dsn := (&url.URL{Scheme: "file", Path: filepath.ToSlash(path), RawQuery: "_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)"}).String()
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	for _, q := range schema {
		if _, err := db.Exec(q); err != nil {
			db.Close()
			return nil, err
		}
	}
	ctx, stop := context.WithCancel(context.Background())
	s := &accounts{
		db: db, mail: cfg.Mail, secure: cfg.Secure, ipHeader: cfg.IPHeader, now: time.Now,
		limits: &limiter{hits: map[string][]time.Time{}}, slots: make(chan struct{}, 4),
		dummy: hashPassword("unused password"), releases: newHub(randomHex(32)), stop: stop,
		tenants: map[string]*tenant{}, devices: map[string]string{}, paired: map[string]string{},
		mesh: cfg.Mesh, meshURL: cfg.MeshURL, relayRate: cfg.RelayRate, relayMonthly: cfg.RelayMonthly,
		rateNext: map[string]time.Time{},
	}
	s.releases.watchRelease(ctx, cfg.Stable, stable)
	s.releases.watchRelease(ctx, cfg.Beta, beta)
	s.routes(cfg.Web)
	go s.janitor(ctx)
	return s, nil
}

func (s *accounts) Close() {
	s.stop()
	s.mu.Lock()
	for _, t := range s.tenants {
		t.hub.reset()
		t.devices.closeAll()
	}
	s.mu.Unlock()
	s.db.Close()
}

func (s *accounts) routes(web http.Handler) {
	m := http.NewServeMux()
	m.HandleFunc("GET /workspace/info", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Write([]byte(`{"application":"anypath","pairing":1,"accounts":1}`))
	})
	m.HandleFunc("GET /ws/releases", s.releases.releases)
	m.HandleFunc("GET /ws/releases/beta", s.releases.betaReleases)
	m.HandleFunc("GET /ws/agent", s.agent)
	m.HandleFunc("POST /api/login", s.login)
	m.HandleFunc("POST /api/logout", s.logout)
	m.HandleFunc("POST /api/account/code", s.sendCode)
	m.HandleFunc("POST /api/account/register", s.register)
	m.HandleFunc("POST /api/account/reset", s.reset)
	m.HandleFunc("POST /api/records/{dataset}", s.writeRecord)
	m.HandleFunc("GET /api/session", s.authed(func(w http.ResponseWriter, r *http.Request, u session) { w.WriteHeader(204) }))
	m.HandleFunc("GET /api/account", s.authed(s.account))
	m.HandleFunc("POST /api/account/password", s.authed(s.changePassword))
	m.HandleFunc("POST /api/account/write-key", s.authed(s.writeKey))
	m.HandleFunc("POST /api/account/delete", s.authed(s.deleteAccount))
	m.HandleFunc("POST /api/device/pair", s.authed(s.pair))
	m.HandleFunc("POST /api/device/login", s.deviceLogin)
	m.HandleFunc("POST /api/devices", s.authed(s.registerDevice))
	m.HandleFunc("GET /api/devices", s.member(s.listDevices))
	m.HandleFunc("DELETE /api/devices/{id}", s.member(s.revokeDevice))
	// Native clients only send GET and POST through their space transport.
	m.HandleFunc("POST /api/devices/{id}/revoke", s.member(s.revokeDevice))
	m.HandleFunc("POST /api/devices/{id}/downloader", s.authed(s.chooseDownloader))
	m.HandleFunc("GET /api/devices/{id}/svc/{rest...}", s.member(s.relay))
	m.HandleFunc("HEAD /api/devices/{id}/svc/{rest...}", s.member(s.relay))
	m.HandleFunc("POST /api/mesh/join", s.meshJoin)
	m.HandleFunc("GET /api/events", s.authed(func(w http.ResponseWriter, r *http.Request, u session) {
		ctx, cancel := context.WithDeadline(r.Context(), u.expires)
		defer cancel()
		s.tenant(u.account).hub.events(w, r.WithContext(ctx))
	}))
	m.HandleFunc("GET /api/records", s.authed(s.readRecords))
	for _, p := range []string{"GET /api/state", "POST /api/download", "POST /api/refresh", "GET /api/file"} {
		m.HandleFunc(p, s.authed(s.download))
	}
	m.Handle("GET /", web)
	s.mux = m
}

func (s *accounts) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
	if strings.HasPrefix(r.URL.Path, "/api/") {
		w.Header().Set("Cache-Control", "no-store")
	}
	s.mux.ServeHTTP(w, r)
}

// ---- helpers ----

func randomHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}
func digest(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }

func hashPassword(p string) string {
	salt := make([]byte, 16)
	rand.Read(salt)
	d, _ := pbkdf2.Key(sha256.New, p, salt, pbkdf2Iters, 32)
	return hex.EncodeToString(salt) + ":" + hex.EncodeToString(d)
}
func checkPassword(encoded, p string) bool {
	saltHex, digestHex, _ := strings.Cut(encoded, ":")
	salt, e1 := hex.DecodeString(saltHex)
	want, e2 := hex.DecodeString(digestHex)
	if e1 != nil || e2 != nil {
		return false
	}
	d, err := pbkdf2.Key(sha256.New, p, salt, pbkdf2Iters, 32)
	return err == nil && hmac.Equal(d, want)
}
func validPassword(p string) bool {
	n := utf8.RuneCountInString(p)
	return utf8.ValidString(p) && n >= 8 && n <= 128
}

func normalizeEmail(s string) (string, bool) {
	s = strings.ToLower(strings.TrimSpace(s))
	if len(s) < 3 || len(s) > 254 || strings.Count(s, "@") != 1 || strings.ContainsAny(s, " \t\r\n<>\"(),;:\\[]") {
		return "", false
	}
	a, err := mail.ParseAddress(s)
	_, domain, _ := strings.Cut(s, "@")
	return s, err == nil && a.Address == s && strings.Contains(domain, ".") && !strings.HasPrefix(domain, ".") && !strings.HasSuffix(domain, ".")
}

var sixDigits = regexp.MustCompile(`^[0-9]{6}$`)

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(v); err != nil {
		http.Error(w, "请求格式错误", 400)
		return false
	}
	return true
}

func (s *accounts) clientIP(r *http.Request) string {
	if s.ipHeader != "" {
		if v := r.Header.Get(s.ipHeader); v != "" {
			parts := strings.Split(v, ",")
			return strings.TrimSpace(parts[len(parts)-1])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func tooMany(w http.ResponseWriter, wait time.Duration) {
	secs := int((wait + time.Second - 1) / time.Second)
	w.Header().Set("Retry-After", strconv.Itoa(secs))
	http.Error(w, fmt.Sprintf("请求过于频繁，请 %d 秒后再试", secs), 429)
}

// ---- rate limiting ----

type limiter struct {
	mu   sync.Mutex
	hits map[string][]time.Time
}
type rule struct {
	key    string
	n      int
	window time.Duration
}

// wait returns how long until every rule allows another attempt.
func (l *limiter) wait(now time.Time, rules ...rule) time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	var longest time.Duration
	for _, r := range rules {
		var in []time.Time
		for _, t := range l.hits[r.key] {
			if now.Sub(t) < r.window {
				in = append(in, t)
			}
		}
		if len(in) >= r.n {
			if d := in[len(in)-r.n].Add(r.window).Sub(now); d > longest {
				longest = d
			}
		}
	}
	return longest
}
func (l *limiter) hit(now time.Time, keys ...string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for _, k := range keys {
		l.hits[k] = append(l.hits[k], now)
	}
}
func (l *limiter) prune(now time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for k, ts := range l.hits {
		var keep []time.Time
		for _, t := range ts {
			if now.Sub(t) < time.Hour {
				keep = append(keep, t)
			}
		}
		if keep == nil {
			delete(l.hits, k)
		} else {
			l.hits[k] = keep
		}
	}
}

// ---- tenants ----

type offline struct{}

func (offline) RoundTrip(*http.Request) (*http.Response, error) { return nil, errors.New("offline") }

func (s *accounts) tenant(id string) *tenant {
	s.mu.Lock()
	defer s.mu.Unlock()
	t := s.tenants[id]
	if t == nil {
		// The hub key is random and never disclosed: devices connect only
		// through a pairing grant. There is no fallback agent.
		h := newHub(randomHex(32))
		h.fallback = offline{}
		target, _ := url.Parse("http://agent")
		t = &tenant{hub: h, proxy: &httputil.ReverseProxy{Rewrite: func(p *httputil.ProxyRequest) {
			p.SetURL(target)
			p.Out.Header.Del("Cookie")
			p.Out.Header.Del("Authorization")
		}, Transport: h, ErrorHandler: func(w http.ResponseWriter, r *http.Request, e error) { http.Error(w, "设备未连接", 503) }}}
		t.devices.conns = map[string]*http2.ClientConn{}
		t.devices.services = map[string][]string{}
		s.tenants[id] = t
	}
	t.used = s.now()
	return t
}

// drop disconnects an account's device and forgets its pairing.
func (s *accounts) drop(id string) {
	s.mu.Lock()
	t := s.tenants[id]
	delete(s.tenants, id)
	if c, ok := s.paired[id]; ok {
		delete(s.devices, c)
		delete(s.paired, id)
	}
	s.mu.Unlock()
	if t != nil {
		t.hub.reset()
		t.devices.closeAll()
	}
}

func (s *accounts) janitor(ctx context.Context) {
	tick := time.NewTicker(5 * time.Minute)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		now := s.now()
		s.limits.prune(now)
		s.mu.Lock()
		for id, t := range s.tenants {
			if now.Sub(t.used) > tenantIdle && t.hub.idle() && t.devices.empty() {
				delete(s.tenants, id)
				if c, ok := s.paired[id]; ok {
					delete(s.devices, c)
					delete(s.paired, id)
				}
			}
		}
		s.mu.Unlock()
		s.db.Exec("DELETE FROM sessions WHERE expires <= $1", now.Unix())
		s.db.Exec("DELETE FROM codes WHERE expires <= $1", now.Unix())
	}
}

// ---- sessions ----

type session struct {
	account, token string
	expires        time.Time
}

func (s *accounts) setCookie(w http.ResponseWriter, r *http.Request, token string) {
	http.SetCookie(w, &http.Cookie{Name: sessionName(r), Value: token, Path: "/", Secure: s.secure, HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: int(cookieTTL / time.Second)})
}
func (s *accounts) clearCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{Name: sessionName(r), Path: "/", MaxAge: -1, HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteStrictMode})
}

func (s *accounts) startSession(w http.ResponseWriter, r *http.Request, account string) error {
	token := randomHex(32)
	if _, err := s.db.Exec("INSERT INTO sessions(digest, account, expires) VALUES($1,$2,$3)", digest(token), account, s.now().Add(sessionTTL).Unix()); err != nil {
		return err
	}
	s.setCookie(w, r, token)
	return nil
}

func (s *accounts) current(_ http.ResponseWriter, r *http.Request) (session, bool) {
	c, err := r.Cookie(sessionName(r))
	if err != nil || len(c.Value) != 64 {
		return session{}, false
	}
	var account string
	var expires int64
	if s.db.QueryRow("SELECT account, expires FROM sessions WHERE digest=$1", digest(c.Value)).Scan(&account, &expires) != nil {
		return session{}, false
	}
	now := s.now()
	if expires <= now.Unix() {
		s.db.Exec("DELETE FROM sessions WHERE digest=$1", digest(c.Value))
		return session{}, false
	}
	// Slide the expiry at most once a day to limit writes. The cookie itself
	// is long-lived and not reissued: native clients restart their connection
	// whenever a response sets a cookie.
	if time.Unix(expires, 0).Sub(now) < sessionTTL-24*time.Hour {
		expires = now.Add(sessionTTL).Unix()
		s.db.Exec("UPDATE sessions SET expires=$1 WHERE digest=$2", expires, digest(c.Value))
		s.mu.Lock()
		t := s.tenants[account]
		s.mu.Unlock()
		if t != nil {
			t.hub.extend(c.Value, time.Unix(expires, 0))
		}
	}
	return session{account: account, token: c.Value, expires: time.Unix(expires, 0)}, true
}

func (s *accounts) authed(next func(http.ResponseWriter, *http.Request, session)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u, ok := s.current(w, r)
		if !ok {
			http.Error(w, "请登录", 401)
			return
		}
		next(w, r, u)
	}
}

// ---- verification codes ----

func codeDigest(email, purpose, code string) string {
	return digest(purpose + "\x00" + email + "\x00" + code)
}

func (s *accounts) issueCode(email, purpose string) (string, error) {
	var n [4]byte
	rand.Read(n[:])
	code := fmt.Sprintf("%06d", binary.BigEndian.Uint32(n[:])%1000000)
	if _, err := s.db.Exec("DELETE FROM codes WHERE email=$1 AND purpose=$2", email, purpose); err != nil {
		return "", err
	}
	_, err := s.db.Exec("INSERT INTO codes(email, purpose, digest, expires) VALUES($1,$2,$3,$4)", email, purpose, codeDigest(email, purpose, code), s.now().Add(codeTTL).Unix())
	return code, err
}

// consumeCode checks a code once. Wrong guesses count against the code and a
// code is discarded after five of them.
func (s *accounts) consumeCode(email, purpose, code string) bool {
	if !sixDigits.MatchString(code) {
		return false
	}
	var want string
	var expires int64
	var attempts int
	if s.db.QueryRow("SELECT digest, expires, attempts FROM codes WHERE email=$1 AND purpose=$2", email, purpose).Scan(&want, &expires, &attempts) != nil {
		return false
	}
	if expires <= s.now().Unix() || attempts >= codeTries {
		s.db.Exec("DELETE FROM codes WHERE email=$1 AND purpose=$2", email, purpose)
		return false
	}
	if !hmac.Equal([]byte(want), []byte(codeDigest(email, purpose, code))) {
		s.db.Exec("UPDATE codes SET attempts=attempts+1 WHERE email=$1 AND purpose=$2", email, purpose)
		return false
	}
	res, err := s.db.Exec("DELETE FROM codes WHERE email=$1 AND purpose=$2 AND digest=$3", email, purpose, want)
	if err != nil {
		return false
	}
	n, _ := res.RowsAffected()
	return n == 1
}

const signature = "\n\nAnyPath\nhttps://anypath.org\n"

func codeMail(purpose, code string) (string, string) {
	action := map[string]string{
		"register": "你正在注册 AnyPath 官方空间。",
		"reset":    "你正在重置 AnyPath 账号密码。",
		"delete":   "你正在注销 AnyPath 账号。注销后账号和空间数据将被删除，无法恢复。",
	}[purpose]
	return "AnyPath 验证码：" + code, action + "\n\n验证码：" + code + "\n\n验证码 10 分钟内有效。如果不是你本人操作，请忽略这封邮件。" + signature
}

const registeredNotice = "有人尝试用这个邮箱注册 AnyPath 官方空间，但该邮箱已注册。\n\n如果是你本人操作，请直接登录；忘记密码可在登录页选择“忘记密码”。如果不是你本人操作，请忽略这封邮件。" + signature

func (s *accounts) accountByEmail(email string) (id, password string, ok bool) {
	ok = s.db.QueryRow("SELECT id, password FROM accounts WHERE email=$1", email).Scan(&id, &password) == nil
	return
}

func (s *accounts) sendCode(w http.ResponseWriter, r *http.Request) {
	var body struct{ Email, Purpose string }
	if !decode(w, r, &body) {
		return
	}
	var email string
	switch body.Purpose {
	case "register", "reset":
		var ok bool
		if email, ok = normalizeEmail(body.Email); !ok {
			http.Error(w, "请填写有效的邮箱地址", 400)
			return
		}
	case "delete":
		u, ok := s.current(w, r)
		if !ok {
			http.Error(w, "请登录", 401)
			return
		}
		if s.db.QueryRow("SELECT email FROM accounts WHERE id=$1", u.account).Scan(&email) != nil {
			http.Error(w, "请登录", 401)
			return
		}
	default:
		http.Error(w, "请求格式错误", 400)
		return
	}
	now, ip := s.now(), s.clientIP(r)
	if d := s.limits.wait(now, rule{"mail:" + email, 1, time.Minute}, rule{"mail:" + email, 5, time.Hour}, rule{"mailip:" + ip, 20, time.Hour}); d > 0 {
		tooMany(w, d)
		return
	}
	s.limits.hit(now, "mail:"+email, "mailip:"+ip)
	_, _, exists := s.accountByEmail(email)
	var subject, text string
	switch {
	case body.Purpose == "register" && exists:
		subject, text = "AnyPath 注册提醒", registeredNotice
	case body.Purpose == "reset" && !exists:
		w.WriteHeader(204)
		return
	default:
		code, err := s.issueCode(email, body.Purpose)
		if err != nil {
			http.Error(w, "服务暂时不可用", 500)
			return
		}
		subject, text = codeMail(body.Purpose, code)
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	if err := s.mail.Send(ctx, email, subject, text); err != nil {
		log.Printf("mail to %s failed: %v", strings.SplitN(email, "@", 2)[1], err)
		s.db.Exec("DELETE FROM codes WHERE email=$1 AND purpose=$2", email, body.Purpose)
		http.Error(w, "邮件发送失败，请稍后再试", 502)
		return
	}
	w.WriteHeader(204)
}

// ---- account endpoints ----

func (s *accounts) register(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email, Code, Password string
		Agree                 bool
	}
	if !decode(w, r, &body) {
		return
	}
	email, ok := normalizeEmail(body.Email)
	switch {
	case !ok:
		http.Error(w, "请填写有效的邮箱地址", 400)
	case !body.Agree:
		http.Error(w, "请先阅读并同意用户协议和隐私政策", 400)
	case !validPassword(body.Password):
		http.Error(w, "密码需为 8 至 128 个字符", 400)
	case !s.consumeCode(email, "register", body.Code):
		http.Error(w, "验证码错误或已过期", 400)
	default:
		id := randomHex(16)
		if _, err := s.db.Exec("INSERT INTO accounts(id, email, password, created) VALUES($1,$2,$3,$4)", id, email, hashPassword(body.Password), s.now().Unix()); err != nil {
			http.Error(w, "该邮箱已注册", 409)
			return
		}
		if s.startSession(w, r, id) != nil {
			http.Error(w, "服务暂时不可用", 500)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(201)
		json.NewEncoder(w).Encode(map[string]string{"email": email})
	}
}

func (s *accounts) login(w http.ResponseWriter, r *http.Request) {
	var body struct{ Email, Username, Password string }
	if !decode(w, r, &body) {
		return
	}
	if body.Email == "" {
		body.Email = body.Username
	}
	email, valid := normalizeEmail(body.Email)
	if !valid {
		email = "invalid"
	}
	now, ip := s.now(), s.clientIP(r)
	if d := s.limits.wait(now, rule{"login:" + email, 10, 15 * time.Minute}, rule{"loginip:" + ip, 50, 15 * time.Minute}); d > 0 {
		tooMany(w, d)
		return
	}
	select {
	case s.slots <- struct{}{}:
		defer func() { <-s.slots }()
	default:
		http.Error(w, "请稍后再试", 429)
		return
	}
	id, encoded, found := s.accountByEmail(email)
	if !found {
		encoded = s.dummy
	}
	if !checkPassword(encoded, body.Password) || !found || !valid {
		s.limits.hit(now, "login:"+email, "loginip:"+ip)
		http.Error(w, "邮箱或密码错误", 401)
		return
	}
	if s.startSession(w, r, id) != nil {
		http.Error(w, "服务暂时不可用", 500)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"email": email})
}

func (s *accounts) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionName(r)); err == nil {
		var account string
		if s.db.QueryRow("SELECT account FROM sessions WHERE digest=$1", digest(c.Value)).Scan(&account) == nil {
			s.db.Exec("DELETE FROM sessions WHERE digest=$1", digest(c.Value))
			s.mu.Lock()
			t := s.tenants[account]
			s.mu.Unlock()
			if t != nil {
				t.hub.revoke(c.Value)
			}
		}
	}
	s.clearCookie(w, r)
}

func (s *accounts) reset(w http.ResponseWriter, r *http.Request) {
	var body struct{ Email, Code, Password string }
	if !decode(w, r, &body) {
		return
	}
	email, ok := normalizeEmail(body.Email)
	if !ok || !validPassword(body.Password) {
		http.Error(w, "请填写有效的邮箱地址和 8 至 128 个字符的密码", 400)
		return
	}
	id, _, exists := s.accountByEmail(email)
	if !exists || !s.consumeCode(email, "reset", body.Code) {
		http.Error(w, "验证码错误或已过期", 400)
		return
	}
	if _, err := s.db.Exec("UPDATE accounts SET password=$1 WHERE id=$2", hashPassword(body.Password), id); err != nil {
		http.Error(w, "服务暂时不可用", 500)
		return
	}
	s.db.Exec("DELETE FROM sessions WHERE account=$1", id)
	s.dropDevices(id)
	s.drop(id)
	w.WriteHeader(204)
}

func (s *accounts) account(w http.ResponseWriter, r *http.Request, u session) {
	var email string
	var keys int
	if s.db.QueryRow("SELECT email, (SELECT count(*) FROM write_keys WHERE account=$1) FROM accounts WHERE id=$1", u.account).Scan(&email, &keys) != nil {
		http.Error(w, "请登录", 401)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"email": email, "writeKey": keys > 0})
}

func (s *accounts) changePassword(w http.ResponseWriter, r *http.Request, u session) {
	var body struct{ Password, New string }
	if !decode(w, r, &body) {
		return
	}
	if !validPassword(body.New) {
		http.Error(w, "密码需为 8 至 128 个字符", 400)
		return
	}
	var encoded string
	if s.db.QueryRow("SELECT password FROM accounts WHERE id=$1", u.account).Scan(&encoded) != nil {
		http.Error(w, "请登录", 401)
		return
	}
	if !checkPassword(encoded, body.Password) {
		http.Error(w, "当前密码错误", 403)
		return
	}
	s.db.Exec("UPDATE accounts SET password=$1 WHERE id=$2", hashPassword(body.New), u.account)
	s.db.Exec("DELETE FROM sessions WHERE account=$1 AND digest<>$2", u.account, digest(u.token))
	s.dropDevices(u.account)
	w.WriteHeader(204)
}

func (s *accounts) writeKey(w http.ResponseWriter, r *http.Request, u session) {
	key := "apw_" + randomHex(32)
	s.db.Exec("DELETE FROM write_keys WHERE account=$1", u.account)
	if _, err := s.db.Exec("INSERT INTO write_keys(account, digest, created) VALUES($1,$2,$3)", u.account, digest(key), s.now().Unix()); err != nil {
		http.Error(w, "服务暂时不可用", 500)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"key": key})
}

func (s *accounts) deleteAccount(w http.ResponseWriter, r *http.Request, u session) {
	var body struct{ Code string }
	if !decode(w, r, &body) {
		return
	}
	var email string
	if s.db.QueryRow("SELECT email FROM accounts WHERE id=$1", u.account).Scan(&email) != nil {
		http.Error(w, "请登录", 401)
		return
	}
	if !s.consumeCode(email, "delete", body.Code) {
		http.Error(w, "验证码错误或已过期", 400)
		return
	}
	tx, err := s.db.Begin()
	if err != nil {
		http.Error(w, "服务暂时不可用", 500)
		return
	}
	for _, q := range []string{"DELETE FROM devices WHERE account=$1", "DELETE FROM downloaders WHERE account=$1", "DELETE FROM relay_usage WHERE account=$1", "DELETE FROM records WHERE account=$1", "DELETE FROM write_keys WHERE account=$1", "DELETE FROM sessions WHERE account=$1", "DELETE FROM accounts WHERE id=$1"} {
		if _, err := tx.Exec(q, u.account); err != nil {
			tx.Rollback()
			http.Error(w, "服务暂时不可用", 500)
			return
		}
	}
	if _, err := tx.Exec("DELETE FROM codes WHERE email=$1", email); err != nil || tx.Commit() != nil {
		tx.Rollback()
		http.Error(w, "服务暂时不可用", 500)
		return
	}
	s.dropDevices(u.account)
	s.drop(u.account)
	s.clearCookie(w, r)
	w.WriteHeader(204)
}

// ---- records ----

func (s *accounts) writeRecord(w http.ResponseWriter, r *http.Request) {
	key, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	var account string
	if !ok || len(key) > 128 || s.db.QueryRow("SELECT account FROM write_keys WHERE digest=$1", digest(key)).Scan(&account) != nil {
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
	if _, err := s.db.Exec("INSERT INTO records(account, dataset, data) VALUES($1,$2,$3)", account, name, string(raw)); err != nil {
		http.Error(w, "write failed", 500)
		return
	}
	s.mu.Lock()
	t := s.tenants[account]
	s.mu.Unlock()
	if t != nil {
		t.hub.notify("records")
	}
	w.WriteHeader(201)
}

func (s *accounts) readRecords(w http.ResponseWriter, r *http.Request, u session) {
	var raw []byte
	err := s.db.QueryRowContext(r.Context(), "SELECT json_group_array(json_object('id',id,'dataset',dataset,'data',json(data),'created',created)) FROM (SELECT * FROM records WHERE account=$1 ORDER BY id DESC LIMIT 100)", u.account).Scan(&raw)
	if err != nil {
		http.Error(w, "read failed", 500)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(raw)
}

// ---- devices ----

func (s *accounts) pair(w http.ResponseWriter, r *http.Request, u session) {
	challenge, ok := readChallenge(w, r)
	if !ok {
		return
	}
	t := s.tenant(u.account)
	s.mu.Lock()
	if owner, taken := s.devices[challenge]; taken && owner != u.account {
		s.mu.Unlock()
		http.Error(w, "配对请求无效", 400)
		return
	}
	if old, ok := s.paired[u.account]; ok {
		delete(s.devices, old)
	}
	s.devices[challenge] = u.account
	s.paired[u.account] = challenge
	s.mu.Unlock()
	t.hub.authorize(challenge, u.token, u.expires)
	w.WriteHeader(204)
}

func (s *accounts) agent(w http.ResponseWriter, r *http.Request) {
	key, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if strings.HasPrefix(key, "apd_") {
		s.deviceTunnel(w, r)
		return
	}
	if len(key) != 64 {
		http.Error(w, "unauthorized", 401)
		return
	}
	s.mu.Lock()
	account, ok := s.devices[digest(key)]
	s.mu.Unlock()
	if !ok {
		http.Error(w, "unauthorized", 401)
		return
	}
	s.tenant(account).hub.agent(w, r)
}
