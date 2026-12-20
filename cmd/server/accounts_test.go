package main

import (
	"context"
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

func newAccountsFixture(t *testing.T, options ...func(*accountConfig)) *accountsFixture {
	f := &accountsFixture{t: t, mail: &mailbox{}, clock: time.Unix(1_800_000_000, 0)}
	cfg := accountConfig{Name: "AnyPath 官方空间", Register: true, TermsURL: "https://anypath.org/terms", PrivacyURL: "https://anypath.org/privacy", Database: filepath.Join(t.TempDir(), "accounts.db"), Mail: f.mail, IPHeader: "X-Test-IP", Web: http.NotFoundHandler()}
	for _, o := range options {
		o(&cfg)
	}
	svc, err := newAccounts(cfg)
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

func TestServerConfig(t *testing.T) {
	t.Setenv("ACCOUNTS_DATABASE", filepath.Join(t.TempDir(), "a.db"))
	// The single-administrator and multi-workspace modes are gone.
	for _, k := range []string{"WORKSPACES_FILE", "ADMIN_USERNAME", "ADMIN_PASSWORD_HASH", "ADMIN_KEY"} {
		t.Setenv(k, "x")
		if _, err := serverSettings(); err == nil || !strings.Contains(err.Error(), "迁移") {
			t.Fatal(k, "accepted:", err)
		}
		t.Setenv(k, "")
	}
	// Mail is optional; without it registration is closed.
	cfg, err := serverSettings()
	if err != nil || cfg.Mail != nil || cfg.Register || cfg.Name != "AnyPath" {
		t.Fatal("without mail", cfg.Mail, cfg.Register, cfg.Name, err)
	}
	t.Setenv("REGISTRATION", "open")
	if cfg, err := serverSettings(); err != nil || cfg.Register {
		t.Fatal("open registration without mail", err)
	}
	t.Setenv("SMTP_HOST", "smtp.example.org")
	if _, err := serverSettings(); err == nil {
		t.Fatal("incomplete mail settings accepted")
	}
	t.Setenv("MAIL_FROM", "AnyPath <noreply@example.org>")
	t.Setenv("SMTP_USERNAME", "api_token")
	secret := filepath.Join(t.TempDir(), "smtp")
	if err := writeFile(secret, "secret-from-file\n"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("SMTP_PASSWORD_FILE", secret)
	t.Setenv("NAME", "我的空间")
	cfg, err = serverSettings()
	if err != nil || !cfg.Register || cfg.Name != "我的空间" {
		t.Fatal(cfg.Register, cfg.Name, err)
	}
	m := cfg.Mail.(*smtpMailer)
	if m.password != "secret-from-file" || m.port != "465" || m.host != "smtp.example.org" {
		t.Fatal("smtp settings", m.port, m.host)
	}
	t.Setenv("REGISTRATION", "closed")
	if cfg, _ := serverSettings(); cfg.Register {
		t.Fatal("closed registration")
	}
	t.Setenv("REGISTRATION", "invite")
	if _, err := serverSettings(); err == nil {
		t.Fatal("unknown registration policy accepted")
	}
	t.Setenv("REGISTRATION", "")
	t.Setenv("ACCOUNTS_DATABASE", "")
	if _, err := serverSettings(); err == nil {
		t.Fatal("no database")
	}
}

// noMail is a self-hosted space without a mail service.
func noMail(c *accountConfig) {
	c.Mail, c.Register, c.Name, c.TermsURL, c.PrivacyURL = nil, false, "家里", "", ""
}

func TestMailOptional(t *testing.T) {
	f := newAccountsFixture(t, noMail)
	u := f.user("10.0.0.1")
	for _, req := range [][2]string{
		{"/api/account/code", `{"email":"a@example.com","purpose":"register"}`},
		{"/api/account/code", `{"email":"a@example.com","purpose":"reset"}`},
		{"/api/account/register", `{"email":"a@example.com","code":"123456","password":"password1","agree":true}`},
		{"/api/account/reset", `{"email":"a@example.com","code":"123456","password":"password1"}`},
	} {
		if c, b, _ := u.do("POST", req[0], req[1]); c != 403 {
			t.Fatal(req, c, b)
		}
	}
	// Accounts made on the command line sign in and add devices without mail.
	if err := f.svc.addAccount("a@example.com", "password1"); err != nil {
		t.Fatal(err)
	}
	if c, b, _ := u.do("POST", "/api/login", `{"email":"a@example.com","password":"password1"}`); c != 200 {
		t.Fatal("login", c, b)
	}
	if c, b, _ := u.do("POST", "/api/device/login", `{"email":"a@example.com","password":"password1","name":"nas","platform":"linux"}`); c != 201 {
		t.Fatal("device", c, b)
	}
	if c, b, _ := u.do("POST", "/api/account/code", `{"purpose":"delete"}`); c != 403 {
		t.Fatal("delete code", c, b)
	}
}

func TestRegistrationClosed(t *testing.T) {
	f := newAccountsFixture(t, func(c *accountConfig) { c.Register = false })
	u := f.user("10.0.0.1")
	if c, _, _ := u.do("POST", "/api/account/code", `{"email":"a@example.com","purpose":"register"}`); c != 403 {
		t.Fatal("register code", c)
	}
	f.svc.addAccount("a@example.com", "password1")
	// Password recovery still works when mail is configured.
	if c, b, _ := u.do("POST", "/api/account/code", `{"email":"a@example.com","purpose":"reset"}`); c != 204 {
		t.Fatal("reset code", c, b)
	}
}

func TestMailUsesSpaceName(t *testing.T) {
	f := newAccountsFixture(t, func(c *accountConfig) { c.Name = "示例团队空间" })
	f.user("10.0.0.1").register("a@example.com", "password1")
	m := f.mail.last(t, "a@example.com")
	if !strings.Contains(m.body, "你正在注册示例团队空间") || strings.Contains(m.body, "官方") || strings.Contains(m.body, "anypath.org") {
		t.Fatal(m.body)
	}
}

func TestSpaceInfo(t *testing.T) {
	cases := []struct {
		option func(*accountConfig)
		want   string
	}{
		{func(*accountConfig) {}, `{"application":"anypath","accounts":1,"name":"AnyPath 官方空间","register":true,"reset":true,"mesh":false,"pluginData":true,"terms_url":"https://anypath.org/terms","privacy_url":"https://anypath.org/privacy"}`},
		{noMail, `{"application":"anypath","accounts":1,"name":"家里","register":false,"reset":false,"mesh":false,"pluginData":true}`},
		{func(c *accountConfig) {
			c.Register, c.Mesh = false, &fakeMesh{}
			c.TermsURL, c.PrivacyURL = "https://example.org/terms", "https://example.org/privacy"
		}, `{"application":"anypath","accounts":1,"name":"AnyPath 官方空间","register":false,"reset":true,"mesh":true,"pluginData":true,"terms_url":"https://example.org/terms","privacy_url":"https://example.org/privacy"}`},
	}
	for _, c := range cases {
		f := newAccountsFixture(t, c.option)
		code, body, h := f.user("10.0.0.1").do("GET", "/workspace/info", "")
		if code != 200 || strings.TrimSpace(body) != c.want || h.Get("Access-Control-Allow-Origin") != "*" {
			t.Fatal(code, body)
		}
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
	if c, _, _ := u.do("GET", "/api/session", ""); c != 204 {
		t.Fatal(c)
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
	if c, _, _ := u.do("GET", "/api/session", ""); c != 401 {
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
	if c, _, _ := u.do("GET", "/api/session", ""); c != 204 {
		t.Fatal(c)
	}
	// Sessions last 30 days and slide with use.
	f.advance(20 * 24 * time.Hour)
	if c, _, h := u.do("GET", "/api/session", ""); c != 204 || h.Get("Set-Cookie") != "" {
		t.Fatal("sliding must not reissue the cookie", c)
	}
	f.advance(20 * 24 * time.Hour)
	if c, _, _ := u.do("GET", "/api/session", ""); c != 204 {
		t.Fatal("session did not slide", c)
	}
	f.advance(31 * 24 * time.Hour)
	if c, _, _ := u.do("GET", "/api/session", ""); c != 401 {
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
		if c, _, _ := u.do("GET", "/api/session", ""); c != 401 {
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
	if c, _, _ := a.do("GET", "/api/session", ""); c != 204 {
		t.Fatal(c)
	}
}

func TestDeleteAccount(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("192.0.2.31")
	u.register("i@example.org", "password i")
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
	if c, _, _ := u.do("GET", "/api/session", ""); c != 401 {
		t.Fatal("session survived deletion", c)
	}
	f.advance(61 * time.Second)
	u.register("i@example.org", "password j")
	if c, _, _ := u.do("GET", "/api/session", ""); c != 204 {
		t.Fatal("cannot register again", c)
	}
}

// Records, write tokens, downloads and device pairing were removed with
// their plugins; an existing database loses their tables.
func TestRemovedFeatures(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("192.0.2.41")
	u.register("k@example.org", "password k")
	for _, path := range []string{"/api/records/news", "/api/account/write-key", "/api/download", "/api/refresh", "/api/device/pair"} {
		if c, _, _ := u.do("POST", path, "{}"); c != 405 && c != 404 {
			t.Fatal(path, c)
		}
	}
	for _, table := range []string{"records", "write_keys", "downloaders"} {
		var n int
		if err := f.svc.db.QueryRow("SELECT count(*) FROM sqlite_master WHERE name=$1", table).Scan(&n); err != nil || n != 0 {
			t.Fatal(table, n, err)
		}
	}
}
