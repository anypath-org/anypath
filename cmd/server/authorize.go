package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Browser authorization of headless devices, after OAuth device
// authorization (RFC 8628). The device asks for a grant and shows a link
// with a short code; a signed-in browser allows or denies it; the device
// polls with a secret only it holds and receives its credential once.
// Grants live in memory for ten minutes (openspec/changes/device-authorization).

const (
	grantTTL      = 10 * time.Minute
	grantInterval = 3 // seconds between polls
	maxGrants     = 1000
	codeLetters   = "BCDFGHJKLMNPQRSTVWXZ"
)

type grantState int

const (
	grantPending grantState = iota
	grantAllowed
	grantDenied
)

type grant struct {
	code, poll         string // poll is the digest of the secret
	name, platform, ip string
	created, expires   time.Time
	state              grantState
	account            string
}

type grants struct {
	mu     sync.Mutex
	byCode map[string]*grant
	byPoll map[string]*grant
}

func (g *grants) init() {
	g.byCode = map[string]*grant{}
	g.byPoll = map[string]*grant{}
}

func (g *grants) drop(x *grant) {
	delete(g.byCode, x.code)
	delete(g.byPoll, x.poll)
}

func (g *grants) prune(now time.Time) {
	g.mu.Lock()
	defer g.mu.Unlock()
	for _, x := range g.byCode {
		if !now.Before(x.expires) {
			g.drop(x)
		}
	}
}

// live returns the unexpired grant with the code; the lock must be held.
func (g *grants) live(code string, now time.Time) *grant {
	x := g.byCode[code]
	if x != nil && !now.Before(x.expires) {
		g.drop(x)
		return nil
	}
	return x
}

func newUserCode() string {
	b := make([]byte, 0, 9)
	buf := make([]byte, 16)
	for len(b) < 9 {
		rand.Read(buf)
		for _, c := range buf {
			// Reject the uneven tail so every letter is equally likely.
			if c >= 240 || len(b) == 9 {
				continue
			}
			if len(b) == 4 {
				b = append(b, '-')
			}
			b = append(b, codeLetters[int(c)%len(codeLetters)])
		}
	}
	return string(b)
}

// normalizeUserCode accepts any case and separators.
func normalizeUserCode(s string) (string, bool) {
	var b []byte
	for _, r := range strings.ToUpper(s) {
		switch {
		case strings.ContainsRune(codeLetters, r):
			b = append(b, byte(r))
		case r == '-' || r == ' ':
		default:
			return "", false
		}
	}
	if len(b) != 8 {
		return "", false
	}
	return string(b[:4]) + "-" + string(b[4:]), true
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

// authorizeDevice starts a grant for a device without a browser.
func (s *accounts) authorizeDevice(w http.ResponseWriter, r *http.Request) {
	name, platform, ok := s.readDevice(w, r)
	if !ok {
		return
	}
	now, ip := s.now(), s.clientIP(r)
	if d := s.limits.wait(now, rule{"devauth:" + ip, 20, 15 * time.Minute}); d > 0 {
		tooMany(w, d)
		return
	}
	s.limits.hit(now, "devauth:"+ip)
	secret := randomHex(32)
	s.grants.mu.Lock()
	if len(s.grants.byCode) >= maxGrants {
		s.grants.mu.Unlock()
		http.Error(w, "服务繁忙，请稍后再试", 503)
		return
	}
	code := newUserCode()
	for s.grants.byCode[code] != nil {
		code = newUserCode()
	}
	x := &grant{code: code, poll: digest(secret), name: name, platform: platform, ip: ip, created: now, expires: now.Add(grantTTL)}
	s.grants.byCode[code] = x
	s.grants.byPoll[x.poll] = x
	s.grants.mu.Unlock()
	writeJSON(w, 201, map[string]any{"code": code, "secret": secret, "expires_in": int(grantTTL / time.Second), "interval": grantInterval})
}

// pollDevice tells the device whether its grant was decided. The device is
// created only here, so its credential never waits on the server.
func (s *accounts) pollDevice(w http.ResponseWriter, r *http.Request) {
	var body struct{ Secret string }
	if !decode(w, r, &body) {
		return
	}
	now := s.now()
	key := digest(body.Secret)
	s.grants.mu.Lock()
	x := s.grants.byPoll[key]
	if x != nil && !now.Before(x.expires) {
		s.grants.drop(x)
		x = nil
	}
	if x == nil {
		s.grants.mu.Unlock()
		http.Error(w, "授权已过期，请重新运行登录", 410)
		return
	}
	if d := s.limits.wait(now, rule{"devpoll:" + key, 30, time.Minute}); d > 0 {
		s.grants.mu.Unlock()
		tooMany(w, d)
		return
	}
	s.limits.hit(now, "devpoll:"+key)
	state, account := x.state, x.account
	if state != grantPending {
		s.grants.drop(x)
	}
	s.grants.mu.Unlock()
	switch state {
	case grantPending:
		writeJSON(w, 202, map[string]string{"status": "pending"})
	case grantDenied:
		http.Error(w, "授权被拒绝", 403)
	case grantAllowed:
		if s.issueDevice(w, account, x.name, x.platform) {
			s.deviceNotice(account, x.name, x.platform, now, "登录方式：浏览器授权\n申请 IP："+x.ip+"\n")
		}
	}
}

type codeBody struct {
	Code  string
	Allow bool
}

// grantFor finds a pending grant for a signed-in account, limiting wrong
// codes per account. It returns with the lock held on success.
func (s *accounts) grantFor(w http.ResponseWriter, r *http.Request, u session) (*grant, codeBody, bool) {
	var body codeBody
	if !decode(w, r, &body) {
		return nil, body, false
	}
	now := s.now()
	key := "devcode:" + u.account
	if d := s.limits.wait(now, rule{key, 20, 15 * time.Minute}); d > 0 {
		tooMany(w, d)
		return nil, body, false
	}
	code, valid := normalizeUserCode(body.Code)
	s.grants.mu.Lock()
	var x *grant
	if valid {
		x = s.grants.live(code, now)
	}
	if x == nil {
		s.grants.mu.Unlock()
		s.limits.hit(now, key)
		http.Error(w, "确认码无效或已过期", 404)
		return nil, body, false
	}
	return x, body, true
}

// lookupGrant shows a signed-in user what is asking to join.
func (s *accounts) lookupGrant(w http.ResponseWriter, r *http.Request, u session) {
	x, _, ok := s.grantFor(w, r, u)
	if !ok {
		return
	}
	defer s.grants.mu.Unlock()
	if x.state != grantPending {
		http.Error(w, "该请求已处理", 409)
		return
	}
	writeJSON(w, 200, map[string]any{"code": x.code, "name": x.name, "platform": x.platform, "ip": x.ip, "created": x.created.Unix(), "expires": x.expires.Unix()})
}

// decideGrant allows or denies a grant for the signed-in account.
func (s *accounts) decideGrant(w http.ResponseWriter, r *http.Request, u session) {
	x, body, ok := s.grantFor(w, r, u)
	if !ok {
		return
	}
	defer s.grants.mu.Unlock()
	if x.state != grantPending {
		http.Error(w, "该请求已处理", 409)
		return
	}
	if !body.Allow {
		x.state = grantDenied
		w.WriteHeader(204)
		return
	}
	var n int
	if err := s.db.QueryRow("SELECT count(*) FROM devices WHERE account=$1", u.account).Scan(&n); err != nil {
		http.Error(w, "服务暂时不可用", 500)
		return
	}
	if n >= maxDevices {
		http.Error(w, errTooManyDevices.Error(), 409)
		return
	}
	x.state, x.account = grantAllowed, u.account
	w.WriteHeader(204)
}

// deviceNotice mails the account that a device joined.
func (s *accounts) deviceNotice(account, name, platform string, now time.Time, extra string) {
	if s.mail == nil {
		return
	}
	var email string
	if s.db.QueryRow("SELECT email FROM accounts WHERE id=$1", account).Scan(&email) != nil {
		return
	}
	s.sendNotice(email, name, platform, now, extra)
}

func (s *accounts) sendNotice(email, name, platform string, now time.Time, extra string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		text := strings.Replace(deviceNotice, "%s", name, 1)
		text = strings.Replace(text, "%s", platform, 1)
		text = strings.Replace(text, "%s", now.UTC().Format("2006-01-02 15:04 UTC"), 1)
		if extra != "" {
			text = strings.Replace(text, "\n\n如果不是", "\n"+strings.TrimSuffix(extra, "\n")+"\n\n如果不是", 1)
		}
		if err := s.mail.Send(ctx, email, "AnyPath 新设备登录提醒", text+s.signature()); err != nil {
			log.Printf("device notice failed: %v", err)
		}
	}()
}

// devicePage serves the web app for /device links.
func devicePage(web http.Handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r2 := r.Clone(r.Context())
		r2.URL.Path = "/"
		r2.URL.RawPath = ""
		web.ServeHTTP(w, r2)
	}
}
