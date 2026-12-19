package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"
)

type grantReply struct {
	Code     string
	Secret   string
	Expires  int `json:"expires_in"`
	Interval int
}

func (u *user) authorize(name string) grantReply {
	u.f.t.Helper()
	code, body, _ := u.do("POST", "/api/device/authorize", `{"name":"`+name+`","platform":"server"}`)
	if code != 201 {
		u.f.t.Fatalf("authorize: %d %s", code, body)
	}
	var g grantReply
	json.Unmarshal([]byte(body), &g)
	return g
}

func (u *user) poll(secret string) (int, string) {
	u.f.t.Helper()
	code, body, _ := u.do("POST", "/api/device/poll", `{"secret":"`+secret+`"}`)
	return code, body
}

func TestDeviceAuthorization(t *testing.T) {
	f := newAccountsFixture(t)
	owner := f.user("10.0.0.1")
	owner.register("owner@example.com", "password123")
	cli := f.user("10.0.0.9")
	g := cli.authorize("VPS")
	if len(g.Code) != 9 || g.Code[4] != '-' || len(g.Secret) < 64 || g.Expires != 600 || g.Interval < 1 {
		t.Fatalf("grant %+v", g)
	}
	if code, _ := cli.poll(g.Secret); code != 202 {
		t.Fatalf("pending poll: %d", code)
	}
	// Signed out requests cannot see or decide.
	if code, _, _ := cli.do("POST", "/api/device/lookup", `{"code":"`+g.Code+`"}`); code != 401 {
		t.Fatalf("anonymous lookup: %d", code)
	}
	if code, _, _ := cli.do("POST", "/api/device/decide", `{"code":"`+g.Code+`","allow":true}`); code != 401 {
		t.Fatalf("anonymous decide: %d", code)
	}
	// The code is accepted in any case and with or without the dash.
	loose := strings.ToLower(strings.ReplaceAll(g.Code, "-", " "))
	code, body, _ := owner.do("POST", "/api/device/lookup", `{"code":"`+loose+`"}`)
	var info struct{ Name, Platform, IP string }
	json.Unmarshal([]byte(body), &info)
	if code != 200 || info.Name != "VPS" || info.Platform != "server" || info.IP != "10.0.0.9" {
		t.Fatalf("lookup: %d %s", code, body)
	}
	code, body, _ = owner.do("POST", "/api/device/decide", `{"code":"`+g.Code+`","allow":true}`)
	if code != 204 || strings.Contains(body, "apd_") {
		t.Fatalf("decide: %d %s", code, body)
	}
	if code, _, _ := owner.do("POST", "/api/device/decide", `{"code":"`+g.Code+`","allow":false}`); code != 409 {
		t.Fatalf("decided twice: %d", code)
	}
	if len(owner.devices()) != 0 {
		t.Fatal("device created before the poll")
	}
	code, body = cli.poll(g.Secret)
	var d issued
	json.Unmarshal([]byte(body), &d)
	if code != 201 || len(d.ID) != 32 || !strings.HasPrefix(d.Credential, "apd_") {
		t.Fatalf("approved poll: %d %s", code, body)
	}
	if code, _ := cli.poll(g.Secret); code != 410 {
		t.Fatalf("second poll: %d", code)
	}
	list := cli.devices("Authorization", "Bearer "+d.Credential)
	if len(list) != 1 || !list[0].Self || list[0].Name != "VPS" {
		t.Fatalf("devices %+v", list)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		f.mail.mu.Lock()
		var notice bool
		for _, m := range f.mail.sent {
			notice = notice || (m.to == "owner@example.com" && strings.Contains(m.subject, "新设备") && strings.Contains(m.body, "VPS") && strings.Contains(m.body, "10.0.0.9"))
		}
		f.mail.mu.Unlock()
		if notice {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("no new device notice")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestDeviceAuthorizationDenied(t *testing.T) {
	f := newAccountsFixture(t)
	owner := f.user("10.0.0.1")
	owner.register("owner@example.com", "password123")
	cli := f.user("10.0.0.9")
	g := cli.authorize("VPS")
	if code, _, _ := owner.do("POST", "/api/device/decide", `{"code":"`+g.Code+`","allow":false}`); code != 204 {
		t.Fatalf("deny: %d", code)
	}
	if code, _ := cli.poll(g.Secret); code != 403 {
		t.Fatalf("denied poll: %d", code)
	}
	if code, _ := cli.poll(g.Secret); code != 410 {
		t.Fatalf("poll after denial: %d", code)
	}
	if len(owner.devices()) != 0 {
		t.Fatal("device created after denial")
	}
}

func TestDeviceAuthorizationExpires(t *testing.T) {
	f := newAccountsFixture(t)
	owner := f.user("10.0.0.1")
	owner.register("owner@example.com", "password123")
	cli := f.user("10.0.0.9")
	g := cli.authorize("VPS")
	f.advance(10*time.Minute + time.Second)
	if code, _, _ := owner.do("POST", "/api/device/lookup", `{"code":"`+g.Code+`"}`); code != 404 {
		t.Fatalf("expired lookup: %d", code)
	}
	if code, _, _ := owner.do("POST", "/api/device/decide", `{"code":"`+g.Code+`","allow":true}`); code != 404 {
		t.Fatalf("expired decide: %d", code)
	}
	if code, _ := cli.poll(g.Secret); code != 410 {
		t.Fatalf("expired poll: %d", code)
	}
	if code, _ := cli.poll(strings.Repeat("0", 64)); code != 410 {
		t.Fatalf("unknown poll: %d", code)
	}
	// Approval waits for the poll; one that expires in between creates nothing.
	g = cli.authorize("VPS")
	owner.do("POST", "/api/device/decide", `{"code":"`+g.Code+`","allow":true}`)
	f.advance(10*time.Minute + time.Second)
	if code, _ := cli.poll(g.Secret); code != 410 {
		t.Fatalf("approved then expired: %d", code)
	}
	if len(owner.devices()) != 0 {
		t.Fatal("device created after expiry")
	}
}

func TestDeviceAuthorizationLimits(t *testing.T) {
	f := newAccountsFixture(t)
	owner := f.user("10.0.0.1")
	owner.register("owner@example.com", "password123")
	if code, _, _ := owner.do("POST", "/api/device/authorize", `{"name":"","platform":"server"}`); code != 400 {
		t.Fatalf("empty name: %d", code)
	}
	if code, _, _ := owner.do("POST", "/api/device/authorize", `{"name":"x","platform":"toaster"}`); code != 400 {
		t.Fatalf("bad platform: %d", code)
	}
	// Guessing codes is limited per account.
	var code int
	for i := 0; i < 21; i++ {
		code, _, _ = owner.do("POST", "/api/device/lookup", `{"code":"BBBB-BBBB"}`)
	}
	if code != 429 {
		t.Fatalf("guessing: %d", code)
	}
	// Requests are limited per address.
	cli := f.user("10.0.0.9")
	for i := 0; i < 20; i++ {
		cli.authorize("VPS")
	}
	if code, _, _ := cli.do("POST", "/api/device/authorize", `{"name":"VPS","platform":"server"}`); code != 429 {
		t.Fatalf("authorize flood: %d", code)
	}
	// Polling faster than allowed slows down.
	g := f.user("10.0.0.10").authorize("VPS")
	for i := 0; i < 31; i++ {
		code, _ = cli.poll(g.Secret)
	}
	if code != 429 {
		t.Fatalf("poll flood: %d", code)
	}
}

func TestDeviceAuthorizationDeviceLimit(t *testing.T) {
	f := newAccountsFixture(t)
	owner := f.user("10.0.0.1")
	owner.register("owner@example.com", "password123")
	for i := 0; i < maxDevices; i++ {
		owner.registerDevice("d", "linux")
	}
	g := f.user("10.0.0.9").authorize("VPS")
	if code, body, _ := owner.do("POST", "/api/device/decide", `{"code":"`+g.Code+`","allow":true}`); code != 409 || !strings.Contains(body, "上限") {
		t.Fatalf("decide over limit: %d %s", code, body)
	}
}

func TestDevicePage(t *testing.T) {
	f := newAccountsFixture(t, func(c *accountConfig) {
		c.Web = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/" {
				http.NotFound(w, r)
				return
			}
			w.Write([]byte("index"))
		})
	})
	if code, body, _ := f.user("10.0.0.1").do("GET", "/device?code=BBBB-BBBB", ""); code != 200 || body != "index" {
		t.Fatalf("device page: %d %s", code, body)
	}
}
