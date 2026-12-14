package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/net/http2"
)

type sentMail struct{ to, subject, body string }

type mailbox struct {
	mu   sync.Mutex
	sent []sentMail
	fail error
}

func (m *mailbox) Send(_ context.Context, to, subject, body string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.fail != nil {
		return m.fail
	}
	m.sent = append(m.sent, sentMail{to, subject, body})
	return nil
}

var codePattern = regexp.MustCompile(`\b[0-9]{6}\b`)

func (m *mailbox) last(t *testing.T, to string) sentMail {
	t.Helper()
	m.mu.Lock()
	defer m.mu.Unlock()
	for i := len(m.sent) - 1; i >= 0; i-- {
		if m.sent[i].to == to {
			return m.sent[i]
		}
	}
	t.Fatalf("no mail to %s", to)
	return sentMail{}
}
func (m *mailbox) code(t *testing.T, to string) string {
	t.Helper()
	c := codePattern.FindString(m.last(t, to).body)
	if c == "" {
		t.Fatal("mail without code")
	}
	return c
}

type accountsFixture struct {
	t      *testing.T
	svc    *accounts
	server *httptest.Server
	mail   *mailbox
	clock  time.Time
	mu     sync.Mutex
}

func newAccountsFixture(t *testing.T) *accountsFixture {
	f := &accountsFixture{t: t, mail: &mailbox{}, clock: time.Unix(1_800_000_000, 0)}
	svc, err := newAccounts(accountConfig{Database: filepath.Join(t.TempDir(), "accounts.db"), Mail: f.mail, IPHeader: "X-Test-IP", Web: http.NotFoundHandler()})
	if err != nil {
		t.Fatal(err)
	}
	svc.now = func() time.Time { f.mu.Lock(); defer f.mu.Unlock(); return f.clock }
	f.svc = svc
	f.server = httptest.NewServer(svc)
	t.Cleanup(func() { f.server.Close(); svc.Close() })
	return f
}
func (f *accountsFixture) advance(d time.Duration) {
	f.mu.Lock()
	f.clock = f.clock.Add(d)
	f.mu.Unlock()
}

type user struct {
	f      *accountsFixture
	client *http.Client
	ip     string
}

func (f *accountsFixture) user(ip string) *user {
	jar, _ := cookiejar.New(nil)
	return &user{f: f, client: &http.Client{Jar: jar}, ip: ip}
}
func (u *user) do(method, path, body string, header ...string) (int, string, http.Header) {
	u.f.t.Helper()
	req, _ := http.NewRequest(method, u.f.server.URL+path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("X-Test-IP", u.ip)
	for i := 0; i+1 < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	res, err := u.client.Do(req)
	if err != nil {
		u.f.t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(b), res.Header
}
func (u *user) register(email, password string) {
	u.f.t.Helper()
	if c, b, _ := u.do("POST", "/api/account/code", `{"email":"`+email+`","purpose":"register"}`); c != 204 {
		u.f.t.Fatal("code", c, b)
	}
	body := fmt.Sprintf(`{"email":%q,"code":%q,"password":%q,"agree":true}`, email, u.f.mail.code(u.f.t, email), password)
	if c, b, _ := u.do("POST", "/api/account/register", body); c != 201 {
		u.f.t.Fatal("register", c, b)
	}
	u.f.advance(61 * time.Second)
}

func writeFile(path, s string) error { return os.WriteFile(path, []byte(s), 0600) }

func TestAccountModeConfig(t *testing.T) {
	t.Setenv("ACCOUNTS_DATABASE", filepath.Join(t.TempDir(), "a.db"))
	t.Setenv("WORKSPACES_FILE", "spaces.json")
	if _, _, err := accountSettings(); err == nil {
		t.Fatal("mixed configuration accepted")
	}
	t.Setenv("WORKSPACES_FILE", "")
	t.Setenv("ADMIN_USERNAME", "admin")
	if _, _, err := accountSettings(); err == nil {
		t.Fatal("administrator credentials accepted in account mode")
	}
	t.Setenv("ADMIN_USERNAME", "")
	t.Setenv("SMTP_HOST", "smtp.example.org")
	t.Setenv("MAIL_FROM", "AnyPath <noreply@example.org>")
	t.Setenv("SMTP_USERNAME", "api_token")
	secret := filepath.Join(t.TempDir(), "smtp")
	if err := writeFile(secret, "secret-from-file\n"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("SMTP_PASSWORD_FILE", secret)
	cfg, on, err := accountSettings()
	if err != nil || !on {
		t.Fatal(on, err)
	}
	m := cfg.Mail.(*smtpMailer)
	if m.password != "secret-from-file" || m.port != "465" || m.host != "smtp.example.org" {
		t.Fatal("smtp settings", m.port, m.host)
	}
	t.Setenv("ACCOUNTS_DATABASE", "")
	if _, on, err := accountSettings(); on || err != nil {
		t.Fatal("account mode without database")
	}
}

func TestRegisterWithEmailCode(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("192.0.2.1")
	if c, b, _ := u.do("POST", "/api/account/code", `{"email":"not-an-email","purpose":"register"}`); c != 400 {
		t.Fatal(c, b)
	}
	if c, _, _ := u.do("POST", "/api/account/code", `{"email":"Alice@Example.org","purpose":"register"}`); c != 204 {
		t.Fatal(c)
	}
	mail := f.mail.last(t, "alice@example.org")
	if !strings.Contains(mail.body, "10 分钟") {
		t.Fatal(mail.body)
	}
	code := f.mail.code(t, "alice@example.org")
	wrong := "000000"
	if code == wrong {
		wrong = "111111"
	}
	register := func(code, password string, agree bool) (int, string) {
		c, b, _ := u.do("POST", "/api/account/register", fmt.Sprintf(`{"email":"alice@example.org","code":%q,"password":%q,"agree":%t}`, code, password, agree))
		return c, b
	}
	if c, _ := register(code, "long enough", false); c != 400 {
		t.Fatal("agreement not required", c)
	}
	if c, _ := register(code, "short", true); c != 400 {
		t.Fatal("short password accepted", c)
	}
	for range 5 {
		if c, _ := register(wrong, "long enough", true); c != 400 {
			t.Fatal("wrong code accepted", c)
		}
	}
	if c, _ := register(code, "long enough", true); c != 400 {
		t.Fatal("code survived five failures", c)
	}
	f.advance(61 * time.Second)
	u.do("POST", "/api/account/code", `{"email":"alice@example.org","purpose":"register"}`)
	code = f.mail.code(t, "alice@example.org")
	f.advance(11 * time.Minute)
	if c, _ := register(code, "long enough", true); c != 400 {
		t.Fatal("expired code accepted", c)
	}
	u.do("POST", "/api/account/code", `{"email":"alice@example.org","purpose":"register"}`)
	code = f.mail.code(t, "alice@example.org")
	if c, b := register(code, "long enough", true); c != 201 {
		t.Fatal(c, b)
	}
	if c, _ := register(code, "long enough", true); c == 201 {
		t.Fatal("code reused")
	}
	if c, b, _ := u.do("GET", "/api/account", ""); c != 200 || !strings.Contains(b, `"email":"alice@example.org"`) {
		t.Fatal(c, b)
	}
	if c, b, _ := u.do("GET", "/api/records", ""); c != 200 || strings.TrimSpace(b) != "[]" {
		t.Fatal(c, b)
	}
	// Registered addresses receive a notice instead of a code; the response is identical.
	f.advance(61 * time.Second)
	other := f.user("192.0.2.2")
	if c, _, _ := other.do("POST", "/api/account/code", `{"email":"alice@example.org","purpose":"register"}`); c != 204 {
		t.Fatal(c)
	}
	notice := f.mail.last(t, "alice@example.org")
	if !strings.Contains(notice.body, "已注册") || codePattern.MatchString(notice.body) {
		t.Fatal(notice.body)
	}
}

func TestCodeLimits(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("192.0.2.9")
	send := func(email string) (int, http.Header) {
		c, _, h := u.do("POST", "/api/account/code", `{"email":"`+email+`","purpose":"register"}`)
		return c, h
	}
	if c, _ := send("a@example.org"); c != 204 {
		t.Fatal(c)
	}
	if c, h := send("a@example.org"); c != 429 || h.Get("Retry-After") == "" {
		t.Fatal("cooldown", c)
	}
	for i := range 4 {
		f.advance(61 * time.Second)
		if c, _ := send("a@example.org"); c != 204 {
			t.Fatal("hourly", i, c)
		}
	}
	f.advance(61 * time.Second)
	if c, _ := send("a@example.org"); c != 429 {
		t.Fatal("sixth code within an hour", c)
	}
	for i := range 15 {
		if c, _ := send(fmt.Sprintf("n%d@example.org", i)); c != 204 {
			t.Fatal("ip", i, c)
		}
	}
	if c, _ := send("last@example.org"); c != 429 {
		t.Fatal("ip limit", c)
	}
	if c, _, _ := f.user("192.0.2.10").do("POST", "/api/account/code", `{"email":"last@example.org","purpose":"register"}`); c != 204 {
		t.Fatal("limit leaked across addresses", c)
	}
}

func TestMailFailure(t *testing.T) {
	f := newAccountsFixture(t)
	f.mail.fail = errors.New("smtp down")
	u := f.user("192.0.2.3")
	if c, b, _ := u.do("POST", "/api/account/code", `{"email":"b@example.org","purpose":"register"}`); c != 502 || !strings.Contains(b, "邮件") {
		t.Fatal(c, b)
	}
	var n int
	if err := f.svc.db.QueryRow("SELECT count(*) FROM codes").Scan(&n); err != nil || n != 0 {
		t.Fatal("code kept after failed send", n, err)
	}
}

func TestLoginAndSessions(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("192.0.2.4")
	u.register("c@example.org", "correct horse")
	if c, _, _ := u.do("POST", "/api/logout", ""); c != 200 {
		t.Fatal(c)
	}
	if c, _, _ := u.do("GET", "/api/records", ""); c != 401 {
		t.Fatal("session survived logout", c)
	}
	_, wrong, _ := u.do("POST", "/api/login", `{"email":"c@example.org","password":"incorrect"}`)
	c, unknown, _ := u.do("POST", "/api/login", `{"email":"nobody@example.org","password":"incorrect"}`)
	if c != 401 || wrong != unknown {
		t.Fatal("login responses differ", wrong, unknown)
	}
	// The existing login form sends a username field.
	if c, b, _ := u.do("POST", "/api/login", `{"username":"C@example.org","password":"correct horse"}`); c != 200 {
		t.Fatal(c, b)
	}
	if c, _, _ := u.do("GET", "/api/records", ""); c != 200 {
		t.Fatal(c)
	}
	// Sessions last 30 days and slide with use.
	f.advance(20 * 24 * time.Hour)
	if c, _, h := u.do("GET", "/api/records", ""); c != 200 || h.Get("Set-Cookie") != "" {
		t.Fatal("sliding must not reissue the cookie", c)
	}
	f.advance(20 * 24 * time.Hour)
	if c, _, _ := u.do("GET", "/api/records", ""); c != 200 {
		t.Fatal("session did not slide", c)
	}
	f.advance(31 * 24 * time.Hour)
	if c, _, _ := u.do("GET", "/api/records", ""); c != 401 {
		t.Fatal("idle session still valid", c)
	}
	attacker := f.user("192.0.2.5")
	for range 10 {
		attacker.do("POST", "/api/login", `{"email":"c@example.org","password":"guess"}`)
	}
	if c, _, _ := attacker.do("POST", "/api/login", `{"email":"c@example.org","password":"correct horse"}`); c != 429 {
		t.Fatal("login failures not limited", c)
	}
}

func TestPasswordReset(t *testing.T) {
	f := newAccountsFixture(t)
	a, b := f.user("192.0.2.6"), f.user("192.0.2.7")
	a.register("d@example.org", "first password")
	if c, _, _ := b.do("POST", "/api/login", `{"email":"d@example.org","password":"first password"}`); c != 200 {
		t.Fatal(c)
	}
	b.do("POST", "/api/account/code", `{"email":"d@example.org","purpose":"reset"}`)
	code := f.mail.code(t, "d@example.org")
	if c, body, _ := b.do("POST", "/api/account/reset", `{"email":"d@example.org","code":"`+code+`","password":"second password"}`); c != 204 {
		t.Fatal(c, body)
	}
	for _, u := range []*user{a, b} {
		if c, _, _ := u.do("GET", "/api/records", ""); c != 401 {
			t.Fatal("session survived reset", c)
		}
	}
	if c, _, _ := a.do("POST", "/api/login", `{"email":"d@example.org","password":"first password"}`); c != 401 {
		t.Fatal(c)
	}
	if c, _, _ := a.do("POST", "/api/login", `{"email":"d@example.org","password":"second password"}`); c != 200 {
		t.Fatal(c)
	}
	// Unknown addresses get the same response and no mail.
	before := len(f.mail.sent)
	if c, _, _ := a.do("POST", "/api/account/code", `{"email":"ghost@example.org","purpose":"reset"}`); c != 204 || len(f.mail.sent) != before {
		t.Fatal("reset for unknown address", c)
	}
	// Changing the password keeps the current session only.
	if c, body, _ := a.do("POST", "/api/account/password", `{"password":"second password","new":"third password"}`); c != 204 {
		t.Fatal(c, body)
	}
	if c, _, _ := a.do("GET", "/api/records", ""); c != 200 {
		t.Fatal(c)
	}
}

func TestAccountIsolation(t *testing.T) {
	f := newAccountsFixture(t)
	a, b := f.user("192.0.2.11"), f.user("192.0.2.12")
	a.register("e@example.org", "password e")
	b.register("f@example.org", "password f")
	key := func(u *user) string {
		c, body, _ := u.do("POST", "/api/account/write-key", "")
		var v struct{ Key string }
		if c != 200 || json.Unmarshal([]byte(body), &v) != nil || len(v.Key) < 32 {
			t.Fatal(c, body)
		}
		return v.Key
	}
	ka, kb := key(a), key(b)
	anon := f.user("192.0.2.13")
	if c, _, _ := anon.do("POST", "/api/records/news", `{"v":1}`, "Authorization", "Bearer "+ka); c != 201 {
		t.Fatal(c)
	}
	if c, _, _ := anon.do("POST", "/api/records/news", `{"v":2}`, "Authorization", "Bearer "+kb); c != 201 {
		t.Fatal(c)
	}
	if c, _, _ := anon.do("GET", "/api/records", "", "Authorization", "Bearer "+ka); c != 401 {
		t.Fatal("write key can read", c)
	}
	_, ra, _ := a.do("GET", "/api/records", "")
	_, rb, _ := b.do("GET", "/api/records", "")
	if !strings.Contains(ra, `"v":1`) || strings.Contains(ra, `"v":2`) || !strings.Contains(rb, `"v":2`) || strings.Contains(rb, `"v":1`) {
		t.Fatal(ra, rb)
	}
	if c, body, _ := a.do("GET", "/api/account", ""); !strings.Contains(body, `"writeKey":true`) || c != 200 {
		t.Fatal(body)
	}
	kn := key(a)
	if c, _, _ := anon.do("POST", "/api/records/news", `{"v":3}`, "Authorization", "Bearer "+ka); c != 401 {
		t.Fatal("old write key still valid", c)
	}
	if c, _, _ := anon.do("POST", "/api/records/news", `{"v":3}`, "Authorization", "Bearer "+kn); c != 201 {
		t.Fatal(c)
	}
	if c, _, _ := anon.do("POST", "/api/login", `{"email":"e@example.org","password":"`+kn+`"}`); c != 401 {
		t.Fatal("write key logs in")
	}
}

func TestAccountDevices(t *testing.T) {
	f := newAccountsFixture(t)
	a, b := f.user("192.0.2.21"), f.user("192.0.2.22")
	a.register("g@example.org", "password g")
	b.register("h@example.org", "password h")
	if c, _, _ := a.do("GET", "/api/state", ""); c != 503 {
		t.Fatal("offline device must not fall back", c)
	}
	secret := strings.Repeat("d", 64)
	challenge := fmt.Sprintf("%x", sha256.Sum256([]byte(secret)))
	if c, _, _ := a.do("POST", "/api/device/pair", `{"challenge":"`+challenge+`"}`); c != 204 {
		t.Fatal(c)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	ws := "ws" + strings.TrimPrefix(f.server.URL, "http") + "/ws/agent"
	if _, r, err := websocket.Dial(ctx, ws, &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": {"Bearer " + strings.Repeat("e", 64)}}}); err == nil || r.StatusCode != 401 {
		t.Fatal("unknown device accepted")
	}
	conn, _, err := websocket.Dial(ctx, ws, &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": {"Bearer " + secret}}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	go (&http2.Server{}).ServeConn(websocket.NetConn(ctx, conn, websocket.MessageBinary), &http2.ServeConnOpts{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/internal/events" {
			w.WriteHeader(200)
			w.(http.Flusher).Flush()
			<-r.Context().Done()
			return
		}
		w.Write([]byte(`{"device":"g"}`))
	})})
	for {
		c, body, _ := a.do("GET", "/api/state", "")
		if c == 200 {
			if body != `{"device":"g"}` {
				t.Fatal(body)
			}
			break
		}
		select {
		case <-ctx.Done():
			t.Fatal("device never connected")
		case <-time.After(20 * time.Millisecond):
		}
	}
	if c, _, _ := b.do("GET", "/api/state", ""); c != 503 {
		t.Fatal("request reached another account's device", c)
	}
}

func TestDeleteAccount(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("192.0.2.31")
	u.register("i@example.org", "password i")
	_, body, _ := u.do("POST", "/api/account/write-key", "")
	var v struct{ Key string }
	json.Unmarshal([]byte(body), &v)
	f.user("192.0.2.32").do("POST", "/api/records/news", `{"v":1}`, "Authorization", "Bearer "+v.Key)
	if c, _, _ := f.user("192.0.2.33").do("POST", "/api/account/code", `{"purpose":"delete"}`); c != 401 {
		t.Fatal("anonymous delete code", c)
	}
	if c, _, _ := u.do("POST", "/api/account/code", `{"purpose":"delete"}`); c != 204 {
		t.Fatal(c)
	}
	code := f.mail.code(t, "i@example.org")
	if c, _, _ := u.do("POST", "/api/account/delete", `{"code":"000000x"}`); c != 400 {
		t.Fatal(c)
	}
	if c, b, _ := u.do("POST", "/api/account/delete", `{"code":"`+code+`"}`); c != 204 {
		t.Fatal(c, b)
	}
	if c, _, _ := u.do("GET", "/api/records", ""); c != 401 {
		t.Fatal("session survived deletion", c)
	}
	if c, _, _ := f.user("192.0.2.34").do("POST", "/api/records/news", `{"v":2}`, "Authorization", "Bearer "+v.Key); c != 401 {
		t.Fatal("write key survived deletion", c)
	}
	f.advance(61 * time.Second)
	u.register("i@example.org", "password j")
	if _, b, _ := u.do("GET", "/api/records", ""); strings.TrimSpace(b) != "[]" {
		t.Fatal("records survived deletion", b)
	}
}
