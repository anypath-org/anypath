package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// Synced plugin data (openspec/changes/pomodoro-plugin, plugin-sync-data).
const pluginKey = "0123456789abcdef0123456789abcdef.org.example.timer"

type pluginDoc struct {
	Value    string `json:"value"`
	Revision int64  `json:"revision"`
	Time     int64  `json:"time"`
}

func (u *user) pluginData(key string) (int, pluginDoc) {
	u.f.t.Helper()
	c, b, _ := u.do("GET", "/api/plugin-data/"+key, "")
	var d pluginDoc
	if c == 200 {
		if err := json.Unmarshal([]byte(b), &d); err != nil {
			u.f.t.Fatal(b, err)
		}
	}
	return c, d
}

func (u *user) putPluginData(key, value string, revision int64) (int, pluginDoc, string) {
	u.f.t.Helper()
	body, _ := json.Marshal(map[string]any{"value": value, "revision": revision})
	c, b, _ := u.do("PUT", "/api/plugin-data/"+key, string(body))
	var d pluginDoc
	json.Unmarshal([]byte(b), &d)
	return c, d, b
}

// events opens the account's event channel and returns a reader of event names.
func (u *user) events(ctx context.Context) func(time.Duration) string {
	u.f.t.Helper()
	base, _ := url.Parse(u.f.server.URL)
	header := http.Header{}
	for _, c := range u.client.Jar.Cookies(base) {
		header.Add("Cookie", c.Name+"="+c.Value)
	}
	header.Set("X-Test-IP", u.ip)
	ws, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(u.f.server.URL, "http")+"/api/events", &websocket.DialOptions{HTTPHeader: header})
	if err != nil {
		u.f.t.Fatal(err)
	}
	u.f.t.Cleanup(func() { ws.CloseNow() })
	return func(wait time.Duration) string {
		c, cancel := context.WithTimeout(ctx, wait)
		defer cancel()
		_, msg, err := ws.Read(c)
		if err != nil {
			return ""
		}
		return string(msg)
	}
}

func TestPluginDataDeclared(t *testing.T) {
	f := newAccountsFixture(t)
	_, body, _ := f.user("10.0.0.1").do("GET", "/workspace/info", "")
	if !strings.Contains(body, `"pluginData":true`) {
		t.Fatal(body)
	}
}

func TestPluginDataReadWrite(t *testing.T) {
	f := newAccountsFixture(t)
	if c, _ := f.user("10.0.0.9").pluginData(pluginKey); c != 401 {
		t.Fatal("anonymous read", c)
	}
	u := f.user("10.0.0.1")
	u.register("a@example.org", "password a")
	c, d := u.pluginData(pluginKey)
	if c != 200 || d.Value != "" || d.Revision != 0 || d.Time != f.clock.UnixMilli() {
		t.Fatal("empty", c, d)
	}
	c, d, b := u.putPluginData(pluginKey, `{"n":1}`, 0)
	if c != 200 || d.Revision != 1 || d.Time != f.clock.UnixMilli() {
		t.Fatal("first write", c, b)
	}
	// Another device of the same account reads the same document.
	other := f.user("10.0.0.2")
	if c, b, _ := other.do("POST", "/api/login", `{"email":"a@example.org","password":"password a"}`); c != 204 && c != 200 {
		t.Fatal("login", c, b)
	}
	if c, d := other.pluginData(pluginKey); c != 200 || d.Value != `{"n":1}` || d.Revision != 1 {
		t.Fatal("second device", c, d)
	}
	// A stale revision is refused with the current document.
	if c, _, b := other.putPluginData(pluginKey, `{"n":2}`, 1); c != 200 {
		t.Fatal("second write", c, b)
	}
	c, d, b = u.putPluginData(pluginKey, `{"n":3}`, 1)
	if c != 409 || d.Value != `{"n":2}` || d.Revision != 2 {
		t.Fatal("conflict", c, b)
	}
	if _, d := u.pluginData(pluginKey); d.Value != `{"n":2}` {
		t.Fatal("conflict changed the document", d)
	}
	// Other accounts and other keys see nothing of it.
	stranger := f.user("10.0.0.3")
	stranger.register("b@example.org", "password b")
	if _, d := stranger.pluginData(pluginKey); d.Revision != 0 || d.Value != "" {
		t.Fatal("other account", d)
	}
	if _, d := u.pluginData("fedcba9876543210fedcba9876543210.org.example.timer"); d.Revision != 0 {
		t.Fatal("other publisher", d)
	}
	// Clearing removes the document.
	if c, _, _ := u.do("DELETE", "/api/plugin-data/"+pluginKey, ""); c != 204 {
		t.Fatal("delete", c)
	}
	if _, d := other.pluginData(pluginKey); d.Revision != 0 || d.Value != "" {
		t.Fatal("after delete", d)
	}
}

func TestPluginDataLimits(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.0.0.1")
	u.register("a@example.org", "password a")
	for _, key := range []string{"short.org.example", "0123456789ABCDEF0123456789abcdef.org.example", "0123456789abcdef0123456789abcdef.", "0123456789abcdef0123456789abcdef.Org", "0123456789abcdef0123456789abcdef.a/b"} {
		if c, _, _ := u.putPluginData(url.PathEscape(key), "x", 0); c != 400 && c != 404 {
			t.Fatal("bad key accepted", key, c)
		}
	}
	// Length counts UTF-16 code units: each emoji takes two.
	if c, _, b := u.putPluginData(pluginKey, strings.Repeat("😀", 32768), 0); c != 200 {
		t.Fatal("65536 units refused", c, b)
	}
	if c, d, b := u.putPluginData(pluginKey, strings.Repeat("😀", 32768)+"x", 1); c != 413 || d.Revision != 0 {
		t.Fatal("65537 units accepted", c, b)
	}
	if _, d := u.pluginData(pluginKey); d.Revision != 1 {
		t.Fatal("oversized write changed the document", d.Revision)
	}
	for i := 1; i < 64; i++ {
		if c, _, b := u.putPluginData(fmt.Sprintf("0123456789abcdef0123456789abcdef.org.example.p%d", i), "x", 0); c != 200 {
			t.Fatal(i, c, b)
		}
	}
	if c, _, b := u.putPluginData("0123456789abcdef0123456789abcdef.org.example.p64", "x", 0); c != 507 {
		t.Fatal("65th plugin accepted", c, b)
	}
	// Existing documents can still be rewritten at the limit.
	if c, _, b := u.putPluginData(pluginKey, "y", 1); c != 200 {
		t.Fatal("rewrite at limit", c, b)
	}
}

func TestPluginDataRate(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.0.0.1")
	u.register("a@example.org", "password a")
	rev := int64(0)
	for i := 0; i < 120; i++ {
		c, d, b := u.putPluginData(pluginKey, "x", rev)
		if c != 200 {
			t.Fatal(i, c, b)
		}
		rev = d.Revision
	}
	if c, _, _ := u.putPluginData(pluginKey, "x", rev); c != 429 {
		t.Fatal("121st write in a minute", c)
	}
	f.advance(61 * time.Second)
	if c, _, b := u.putPluginData(pluginKey, "x", rev); c != 200 {
		t.Fatal("after a minute", c, b)
	}
}

func TestPluginDataEvents(t *testing.T) {
	f := newAccountsFixture(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	a := f.user("10.0.0.1")
	a.register("a@example.org", "password a")
	b := f.user("10.0.0.2")
	b.register("b@example.org", "password b")
	mine, theirs := a.events(ctx), b.events(ctx)
	// Each channel opens with a sync event.
	if e := mine(2 * time.Second); e != "sync" {
		t.Fatal("open", e)
	}
	if e := theirs(2 * time.Second); e != "sync" {
		t.Fatal("open", e)
	}
	if c, _, body := a.putPluginData(pluginKey, "x", 0); c != 200 {
		t.Fatal(c, body)
	}
	if e := mine(2 * time.Second); e != "plugin-data:"+pluginKey {
		t.Fatal("write event", e)
	}
	if c, _, _ := a.do("DELETE", "/api/plugin-data/"+pluginKey, ""); c != 204 {
		t.Fatal("delete", c)
	}
	if e := mine(2 * time.Second); e != "plugin-data:"+pluginKey {
		t.Fatal("delete event", e)
	}
	if e := theirs(300 * time.Millisecond); e != "" {
		t.Fatal("other account notified", e)
	}
	// A refused write is not an event.
	a.putPluginData(pluginKey, "x", 5)
	if e := mine(300 * time.Millisecond); e != "" {
		t.Fatal("conflict notified", e)
	}
}

func TestPluginDataDeletedWithAccount(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.0.0.1")
	u.register("a@example.org", "password a")
	u.putPluginData(pluginKey, "x", 0)
	v := f.user("10.0.0.2")
	v.register("b@example.org", "password b")
	v.putPluginData(pluginKey, "y", 0)
	// Signing out of the web page with a mailed code.
	if c, _, _ := u.do("POST", "/api/account/code", `{"purpose":"delete"}`); c != 204 {
		t.Fatal(c)
	}
	if c, b, _ := u.do("POST", "/api/account/delete", `{"code":"`+f.mail.code(t, "a@example.org")+`"}`); c != 204 {
		t.Fatal(c, b)
	}
	// The server command.
	if err := f.svc.removeAccount("b@example.org"); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := f.svc.db.QueryRow("SELECT count(*) FROM plugin_data").Scan(&n); err != nil || n != 0 {
		t.Fatal("left behind", n, err)
	}
}
