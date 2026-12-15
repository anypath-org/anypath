package main

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/coder/websocket"
	"golang.org/x/net/http2"
)

// Devices of an official account. Each device has its own credential
// (stored as a digest) and its own tunnel; any number may be online.
// Credentials only reach device endpoints. See docs/decisions/0009.

const maxDevices = 20

var platforms = map[string]bool{"windows": true, "macos": true, "linux": true, "android": true, "server": true}

func validDeviceName(s string) bool {
	n := 0
	for _, r := range s {
		if unicode.IsControl(r) {
			return false
		}
		n++
	}
	return n >= 1 && n <= 48 && strings.TrimSpace(s) == s
}

var deviceIDPattern = regexp.MustCompile(`^[a-f0-9]{32}$`)

// deviceConns holds the online tunnels of one account.
type deviceConns struct {
	mu    sync.Mutex
	conns map[string]*http2.ClientConn
	// services each online device offers, as it last reported.
	services map[string][]string
}

func (d *deviceConns) offered(id string) []string {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.services[id]
}

// offering returns the tunnel of a device if it is online and offers the service.
func (d *deviceConns) offering(id, service string) *http2.ClientConn {
	d.mu.Lock()
	defer d.mu.Unlock()
	if slices.Contains(d.services[id], service) {
		return d.conns[id]
	}
	return nil
}

func (d *deviceConns) get(id string) *http2.ClientConn {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.conns[id]
}

func (d *deviceConns) online(id string) bool { return d.get(id) != nil }

func (d *deviceConns) empty() bool { d.mu.Lock(); defer d.mu.Unlock(); return len(d.conns) == 0 }

func (d *deviceConns) closeAll() {
	d.mu.Lock()
	conns := d.conns
	d.conns = map[string]*http2.ClientConn{}
	d.services = map[string][]string{}
	d.mu.Unlock()
	for _, c := range conns {
		c.Close()
	}
}

func (d *deviceConns) close(id string) {
	d.mu.Lock()
	c := d.conns[id]
	delete(d.conns, id)
	delete(d.services, id)
	d.mu.Unlock()
	if c != nil {
		c.Close()
	}
}

// createDevice stores a new device and returns its credential.
func (s *accounts) createDevice(account, name, platform string) (id, credential string, err error) {
	var n int
	if err = s.db.QueryRow("SELECT count(*) FROM devices WHERE account=$1", account).Scan(&n); err != nil {
		return
	}
	if n >= maxDevices {
		return "", "", errTooManyDevices
	}
	id, credential = randomHex(16), "apd_"+randomHex(32)
	now := s.now().Unix()
	_, err = s.db.Exec("INSERT INTO devices(id, account, name, platform, digest, created, seen) VALUES($1,$2,$3,$4,$5,$6,$6)", id, account, name, platform, digest(credential), now)
	return
}

type deviceError string

func (e deviceError) Error() string { return string(e) }

const errTooManyDevices = deviceError("设备数量已达上限，请先在「我的设备」中移除不用的设备")

func (s *accounts) readDevice(w http.ResponseWriter, r *http.Request) (name, platform string, ok bool) {
	var body struct{ Name, Platform string }
	if !decode(w, r, &body) {
		return
	}
	if !validDeviceName(body.Name) || !platforms[body.Platform] {
		http.Error(w, "设备名称或平台无效", 400)
		return
	}
	return body.Name, body.Platform, true
}

func (s *accounts) issueDevice(w http.ResponseWriter, account, name, platform string) bool {
	id, cred, err := s.createDevice(account, name, platform)
	if err == errTooManyDevices {
		http.Error(w, err.Error(), 409)
		return false
	}
	if err != nil {
		http.Error(w, "服务暂时不可用", 500)
		return false
	}
	s.notifyDevices(account)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(201)
	json.NewEncoder(w).Encode(map[string]string{"id": id, "credential": cred})
	return true
}

// registerDevice gives the signed-in client a device credential.
func (s *accounts) registerDevice(w http.ResponseWriter, r *http.Request, u session) {
	name, platform, ok := s.readDevice(w, r)
	if ok {
		s.issueDevice(w, u.account, name, platform)
	}
}

const deviceNotice = "你的 AnyPath 账号在一台新设备上登录：\n\n设备名称：%s\n平台：%s\n时间：%s\n\n如果不是你本人操作，请立即登录 AnyPath，在「设置 → 我的设备」中移除该设备并修改密码。修改密码后所有设备都需要重新登录。" + signature

// deviceLogin signs a headless device in with the account password. The
// password is not stored on the device; it receives a device credential.
func (s *accounts) deviceLogin(w http.ResponseWriter, r *http.Request) {
	var body struct{ Email, Password, Name, Platform string }
	if !decode(w, r, &body) {
		return
	}
	if !validDeviceName(body.Name) || !platforms[body.Platform] {
		http.Error(w, "设备名称或平台无效", 400)
		return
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
	if !s.issueDevice(w, id, body.Name, body.Platform) {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		text := strings.Replace(deviceNotice, "%s", body.Name, 1)
		text = strings.Replace(text, "%s", body.Platform, 1)
		text = strings.Replace(text, "%s", now.UTC().Format("2006-01-02 15:04 UTC"), 1)
		if err := s.mail.Send(ctx, email, "AnyPath 新设备登录提醒", text); err != nil {
			log.Printf("device notice failed: %v", err)
		}
	}()
}

// deviceAuth identifies a device by its credential.
func (s *accounts) deviceAuth(r *http.Request) (account, id string, ok bool) {
	key, present := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !present || !strings.HasPrefix(key, "apd_") || len(key) != 68 {
		return "", "", false
	}
	ok = s.db.QueryRow("SELECT account, id FROM devices WHERE digest=$1", digest(key)).Scan(&account, &id) == nil
	return
}

// member accepts a session or a device credential of the account.
func (s *accounts) member(next func(w http.ResponseWriter, r *http.Request, account, device string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if account, id, ok := s.deviceAuth(r); ok {
			next(w, r, account, id)
			return
		}
		u, ok := s.current(w, r)
		if !ok {
			http.Error(w, "请登录", 401)
			return
		}
		next(w, r, u.account, "")
	}
}

func (s *accounts) listDevices(w http.ResponseWriter, r *http.Request, account, self string) {
	// One database connection: finish this query before the list query.
	downloader, _ := s.downloader(account)
	rows, err := s.db.Query("SELECT id, name, platform, created, seen FROM devices WHERE account=$1 ORDER BY created, rowid", account)
	if err != nil {
		http.Error(w, "服务暂时不可用", 500)
		return
	}
	defer rows.Close()
	t := s.tenant(account)
	out := []map[string]any{}
	for rows.Next() {
		var id, name, platform string
		var created, seen int64
		if rows.Scan(&id, &name, &platform, &created, &seen) != nil {
			continue
		}
		services := t.devices.offered(id)
		if services == nil {
			services = []string{}
		}
		out = append(out, map[string]any{
			"id": id, "name": name, "platform": platform, "online": t.devices.online(id),
			"created": time.Unix(created, 0).UTC().Format(time.RFC3339), "seen": time.Unix(seen, 0).UTC().Format(time.RFC3339),
			"self": id == self, "services": services, "downloader": id == downloader,
		})
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(out)
}

// revokeDevice removes a device. A device may also remove itself.
func (s *accounts) revokeDevice(w http.ResponseWriter, r *http.Request, account, self string) {
	id := r.PathValue("id")
	if self != "" && id != self {
		http.Error(w, "forbidden", 403)
		return
	}
	res, err := s.db.Exec("DELETE FROM devices WHERE id=$1 AND account=$2", id, account)
	if err != nil {
		http.Error(w, "服务暂时不可用", 500)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		http.NotFound(w, r)
		return
	}
	s.db.Exec("DELETE FROM downloaders WHERE device=$1", id)
	s.tenant(account).devices.close(id)
	if s.mesh != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
		if err := s.mesh.remove(ctx, account, id); err != nil {
			log.Printf("mesh remove failed: %v", err)
		}
		cancel()
	}
	s.notifyDevices(account)
	w.WriteHeader(204)
}

// dropDevices revokes every device of an account (password change, reset,
// account deletion).
func (s *accounts) dropDevices(account string) {
	s.db.Exec("DELETE FROM devices WHERE account=$1", account)
	s.db.Exec("DELETE FROM downloaders WHERE account=$1", account)
	s.mu.Lock()
	t := s.tenants[account]
	s.mu.Unlock()
	if t != nil {
		t.devices.closeAll()
	}
	if s.mesh != nil {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			if err := s.mesh.removeAccount(ctx, account); err != nil {
				log.Printf("mesh account removal failed: %v", err)
			}
		}()
	}
}

func (s *accounts) notifyDevices(account string) {
	s.mu.Lock()
	t := s.tenants[account]
	s.mu.Unlock()
	if t != nil {
		t.hub.notify("devices")
		// The download device may have changed with the list.
		t.hub.notify("state")
	}
}

var serviceName = regexp.MustCompile(`^[a-z]{1,16}$`)

// deviceServices asks a device what it offers.
func deviceServices(ctx context.Context, conn *http2.ClientConn) []string {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", "http://device/svc/info", nil)
	resp, err := conn.RoundTrip(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	var info struct{ Services []string }
	if resp.StatusCode != 200 || json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&info) != nil {
		return nil
	}
	out := []string{}
	for _, name := range info.Services {
		if serviceName.MatchString(name) && !slices.Contains(out, name) && len(out) < 8 {
			out = append(out, name)
		}
	}
	return out
}

// deviceTunnel accepts a credentialed device on /ws/agent.
func (s *accounts) deviceTunnel(w http.ResponseWriter, r *http.Request) {
	account, id, ok := s.deviceAuth(r)
	if !ok {
		http.Error(w, "unauthorized", 401)
		return
	}
	ws, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer ws.CloseNow()
	tr := &http2.Transport{ReadIdleTimeout: 20 * time.Second, PingTimeout: 10 * time.Second, WriteByteTimeout: 15 * time.Second}
	conn, err := tr.NewClientConn(websocket.NetConn(r.Context(), ws, websocket.MessageBinary))
	if err != nil {
		return
	}
	defer conn.Close()
	req, _ := http.NewRequestWithContext(r.Context(), "GET", "http://device/internal/events", nil)
	resp, err := conn.RoundTrip(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return
	}
	// The device may have been revoked while connecting.
	if a, i, ok := s.deviceAuth(r); !ok || a != account || i != id {
		return
	}
	services := deviceServices(r.Context(), conn)
	// The device may have been revoked while connecting.
	if a, i, ok := s.deviceAuth(r); !ok || a != account || i != id {
		return
	}
	t := s.tenant(account)
	t.devices.mu.Lock()
	old := t.devices.conns[id]
	t.devices.conns[id] = conn
	t.devices.services[id] = services
	t.devices.mu.Unlock()
	if old != nil {
		old.Close()
	}
	s.db.Exec("UPDATE devices SET seen=$1 WHERE id=$2", s.now().Unix(), id)
	s.notifyDevices(account)
	defer func() {
		t.devices.mu.Lock()
		if t.devices.conns[id] == conn {
			delete(t.devices.conns, id)
			delete(t.devices.services, id)
		}
		t.devices.mu.Unlock()
		s.db.Exec("UPDATE devices SET seen=$1 WHERE id=$2", s.now().Unix(), id)
		s.notifyDevices(account)
	}()
	scanner := bufio.NewScanner(resp.Body)
	for scanner.Scan() {
		switch scanner.Text() {
		case "info":
			services := deviceServices(r.Context(), conn)
			t.devices.mu.Lock()
			if t.devices.conns[id] == conn {
				t.devices.services[id] = services
			}
			t.devices.mu.Unlock()
			s.notifyDevices(account)
		case "state":
			if current, _ := s.downloader(account); current == id {
				t.hub.notify("state")
			}
		}
	}
}

// downloader returns the account's download device: the one the user chose
// if it still offers downloads or is offline (then conn is nil and nothing
// replaces it), otherwise the earliest device that is online and offers
// them. id is empty when there is none.
func (s *accounts) downloader(account string) (id string, conn *http2.ClientConn) {
	t := s.tenant(account)
	var chosen string
	s.db.QueryRow("SELECT device FROM downloaders WHERE account=$1", account).Scan(&chosen)
	if chosen != "" {
		if c := t.devices.offering(chosen, "cloud"); c != nil || !t.devices.online(chosen) {
			return chosen, c
		}
	}
	rows, err := s.db.Query("SELECT id FROM devices WHERE account=$1 ORDER BY created, rowid", account)
	if err != nil {
		return "", nil
	}
	defer rows.Close()
	for rows.Next() {
		var candidate string
		if rows.Scan(&candidate) == nil {
			if c := t.devices.offering(candidate, "cloud"); c != nil {
				return candidate, c
			}
		}
	}
	return "", nil
}

// chooseDownloader makes one of the account's devices its download device.
func (s *accounts) chooseDownloader(w http.ResponseWriter, r *http.Request, u session) {
	id := r.PathValue("id")
	var owner string
	if !deviceIDPattern.MatchString(id) || s.db.QueryRow("SELECT account FROM devices WHERE id=$1", id).Scan(&owner) != nil || owner != u.account {
		http.NotFound(w, r)
		return
	}
	if _, err := s.db.Exec("INSERT INTO downloaders(account, device) VALUES($1,$2) ON CONFLICT(account) DO UPDATE SET device=excluded.device", u.account, id); err != nil {
		http.Error(w, "服务暂时不可用", 500)
		return
	}
	s.notifyDevices(u.account)
	w.WriteHeader(204)
}

var forwardRequest = []string{"Range", "If-Range", "If-Modified-Since", "If-None-Match", "Accept"}
var forwardResponse = []string{"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Last-Modified", "ETag", "Content-Disposition", "Content-Security-Policy"}

// download serves the download interface (state, download, refresh, file)
// from the account's download device. Without one it falls back to a paired
// client from before account devices offered downloads. Like that channel,
// it is not counted against the relay limits.
func (s *accounts) download(w http.ResponseWriter, r *http.Request, u session) {
	t := s.tenant(u.account)
	id, conn := s.downloader(u.account)
	if id == "" {
		if r.URL.Path == "/api/state" && !t.hub.connected() {
			w.Header().Set("X-AnyPath-Transport", "poll")
		}
		t.proxy.ServeHTTP(w, r)
		return
	}
	if conn == nil {
		http.Error(w, "设备未连接", 503)
		return
	}
	out, err := http.NewRequestWithContext(r.Context(), r.Method, "http://device/svc/cloud"+r.URL.Path, nil)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	out.URL.RawQuery = r.URL.RawQuery
	for _, h := range forwardRequest {
		if v := r.Header.Get(h); v != "" {
			out.Header.Set(h, v)
		}
	}
	resp, err := conn.RoundTrip(out)
	if err != nil {
		http.Error(w, "设备未连接", 503)
		return
	}
	defer resp.Body.Close()
	for _, h := range forwardResponse {
		if v := resp.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	flush := http.NewResponseController(w)
	buf := make([]byte, 32<<10)
	for {
		n, err := resp.Body.Read(buf)
		if n > 0 {
			if _, werr := w.Write(buf[:n]); werr != nil {
				return
			}
			flush.Flush()
		}
		if err != nil {
			return
		}
	}
}

// relay forwards GET /api/devices/{id}/svc/... to the device's tunnel. It is
// the fallback when the private network cannot be used and the only path for
// the web client. Rate and monthly volume are limited per account.
func (s *accounts) relay(w http.ResponseWriter, r *http.Request, account, _ string) {
	id := r.PathValue("id")
	if !deviceIDPattern.MatchString(id) {
		http.NotFound(w, r)
		return
	}
	var owner string
	if s.db.QueryRow("SELECT account FROM devices WHERE id=$1", id).Scan(&owner) != nil || owner != account {
		http.NotFound(w, r)
		return
	}
	conn := s.tenant(account).devices.get(id)
	if conn == nil {
		http.Error(w, "设备未连接", 503)
		return
	}
	month := s.now().UTC().Format("2006-01")
	if s.relayMonthly > 0 && s.usage(account, month) >= s.relayMonthly {
		http.Error(w, "本月经服务器转发的流量已用完，可在设备间直连时继续使用", 429)
		return
	}
	out, err := http.NewRequestWithContext(r.Context(), r.Method, "http://device/svc/"+r.PathValue("rest"), nil)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	out.URL.RawQuery = r.URL.RawQuery
	for _, h := range []string{"Range", "If-Range", "If-Modified-Since", "If-None-Match", "Accept"} {
		if v := r.Header.Get(h); v != "" {
			out.Header.Set(h, v)
		}
	}
	resp, err := conn.RoundTrip(out)
	if err != nil {
		http.Error(w, "设备未连接", 502)
		return
	}
	defer resp.Body.Close()
	for _, h := range []string{"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Last-Modified", "ETag"} {
		if v := resp.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.WriteHeader(resp.StatusCode)
	n := s.throttled(w, resp.Body, account)
	s.addUsage(account, month, n)
}

// throttled copies with the account's relay rate.
func (s *accounts) throttled(w http.ResponseWriter, body io.Reader, account string) int64 {
	buf := make([]byte, 32<<10)
	var total int64
	flush := http.NewResponseController(w)
	for {
		k, err := body.Read(buf)
		if k > 0 {
			if s.relayRate > 0 {
				s.rateWait(account, k)
			}
			if _, werr := w.Write(buf[:k]); werr != nil {
				return total
			}
			total += int64(k)
			flush.Flush()
		}
		if err != nil {
			return total
		}
	}
}

// rateWait reserves n bytes of the account's relay budget.
func (s *accounts) rateWait(account string, n int) {
	s.rateMu.Lock()
	now := time.Now()
	next := s.rateNext[account]
	if next.Before(now) {
		next = now
	}
	end := next.Add(time.Duration(float64(n) / float64(s.relayRate) * float64(time.Second)))
	s.rateNext[account] = end
	s.rateMu.Unlock()
	if d := time.Until(end); d > 0 {
		time.Sleep(d)
	}
}

func (s *accounts) usage(account, month string) int64 {
	var n int64
	s.db.QueryRow("SELECT bytes FROM relay_usage WHERE account=$1 AND month=$2", account, month).Scan(&n)
	return n
}

func (s *accounts) addUsage(account, month string, n int64) {
	if n > 0 {
		s.db.Exec("INSERT INTO relay_usage(account, month, bytes) VALUES($1,$2,$3) ON CONFLICT(account, month) DO UPDATE SET bytes=bytes+excluded.bytes", account, month, n)
	}
}

// meshJoin gives a device a one-time key for the account's private network.
func (s *accounts) meshJoin(w http.ResponseWriter, r *http.Request) {
	account, id, ok := s.deviceAuth(r)
	if !ok {
		http.Error(w, "unauthorized", 401)
		return
	}
	if s.mesh == nil {
		http.Error(w, "组网未启用", 503)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	key, err := s.mesh.join(ctx, account, id)
	if err != nil {
		log.Printf("mesh join failed: %v", err)
		http.Error(w, "组网暂时不可用", 502)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"control": s.meshURL, "key": key, "hostname": id})
}
