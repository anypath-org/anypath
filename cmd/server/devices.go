package main

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"regexp"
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

// platformHeader carries the device program's system on /ws/agent; it
// matches internal/mesh, which the server does not import.
const platformHeader = "X-AnyPath-Platform"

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
	d.mu.Unlock()
	for _, c := range conns {
		c.Close()
	}
}

func (d *deviceConns) close(id string) {
	d.mu.Lock()
	c := d.conns[id]
	delete(d.conns, id)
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

const deviceNotice = "你的 AnyPath 账号在一台新设备上登录：\n\n设备名称：%s\n平台：%s\n时间：%s\n\n如果不是你本人操作，请立即登录 AnyPath，在「设置 → 我的设备」中移除该设备并修改密码。修改密码后所有设备都需要重新登录。"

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
	if s.issueDevice(w, id, body.Name, body.Platform) && s.mail != nil {
		s.sendNotice(email, body.Name, body.Platform, now, "")
	}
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
	rows, err := s.db.Query("SELECT id, name, platform, created, seen FROM devices WHERE account=$1 ORDER BY created", account)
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
		out = append(out, map[string]any{
			"id": id, "name": name, "platform": platform, "online": t.devices.online(id),
			"created": time.Unix(created, 0).UTC().Format(time.RFC3339), "seen": time.Unix(seen, 0).UTC().Format(time.RFC3339),
			"self": id == self,
		})
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(out)
}

// renameDevice changes the name a device is listed under. A device may
// rename only itself.
func (s *accounts) renameDevice(w http.ResponseWriter, r *http.Request, account, self string) {
	id := r.PathValue("id")
	if self != "" && id != self {
		http.Error(w, "forbidden", 403)
		return
	}
	var body struct{ Name string }
	if !decode(w, r, &body) {
		return
	}
	if !validDeviceName(body.Name) {
		http.Error(w, "设备名称需为 1–48 个字符", 400)
		return
	}
	res, err := s.db.Exec("UPDATE devices SET name=$1 WHERE id=$2 AND account=$3", body.Name, id, account)
	if err != nil {
		http.Error(w, "服务暂时不可用", 500)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		http.NotFound(w, r)
		return
	}
	s.notifyDevices(account)
	w.WriteHeader(204)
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
	s.mu.Lock()
	t := s.tenants[account]
	s.mu.Unlock()
	if t != nil {
		t.devices.closeAll()
	}
	go s.removeNodes(account)
}

// removeNodes deletes the account's nodes from the mesh control plane.
func (s *accounts) removeNodes(account string) error {
	if s.mesh == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	err := s.mesh.removeAccount(ctx, account)
	if err != nil {
		log.Printf("mesh account removal failed: %v", err)
	}
	return err
}

// sweepDevices closes tunnels of devices removed by another process, such as
// the account command.
func (s *accounts) sweepDevices() {
	s.mu.Lock()
	tenants := make([]*tenant, 0, len(s.tenants))
	for _, t := range s.tenants {
		tenants = append(tenants, t)
	}
	s.mu.Unlock()
	for _, t := range tenants {
		t.devices.mu.Lock()
		ids := make([]string, 0, len(t.devices.conns))
		for id := range t.devices.conns {
			ids = append(ids, id)
		}
		t.devices.mu.Unlock()
		for _, id := range ids {
			var n int
			if s.db.QueryRow("SELECT count(*) FROM devices WHERE id=$1", id).Scan(&n) == nil && n == 0 {
				t.devices.close(id)
				t.hub.notify("devices")
			}
		}
	}
}

func (s *accounts) notifyDevices(account string) {
	s.mu.Lock()
	t := s.tenants[account]
	s.mu.Unlock()
	if t != nil {
		t.hub.notify("devices")
	}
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
	// The device program reports the system it runs; agents that logged
	// in before it did were recorded as "server". Unknown values are ignored.
	if p := r.Header.Get(platformHeader); platforms[p] {
		s.db.Exec("UPDATE devices SET platform=$1 WHERE id=$2 AND account=$3", p, id, account)
	}
	t := s.tenant(account)
	t.devices.mu.Lock()
	old := t.devices.conns[id]
	t.devices.conns[id] = conn
	t.devices.mu.Unlock()
	if old != nil {
		old.Close()
	}
	s.db.Exec("UPDATE devices SET seen=$1 WHERE id=$2", s.now().Unix(), id)
	t.hub.notify("devices")
	defer func() {
		t.devices.mu.Lock()
		if t.devices.conns[id] == conn {
			delete(t.devices.conns, id)
		}
		t.devices.mu.Unlock()
		s.db.Exec("UPDATE devices SET seen=$1 WHERE id=$2", s.now().Unix(), id)
		t.hub.notify("devices")
	}()
	scanner := bufio.NewScanner(resp.Body)
	for scanner.Scan() {
	}
}

// relayBody limits a request body to a device service; peerHeader names
// the requester to it. Both match internal/mesh, which the server does not
// import.
const (
	relayBody  = 64 << 20
	peerHeader = "X-AnyPath-Peer"
)

// relay forwards /api/devices/{id}/svc/... to the device's tunnel. It is
// the fallback when two devices cannot reach each other over the private
// network, and the only path for the browser client. Both directions are
// throttled and counted against the account's monthly relay volume.
func (s *accounts) relay(w http.ResponseWriter, r *http.Request, account, device string) {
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
	if r.ContentLength > relayBody {
		http.Error(w, "请求体过大", 413)
		return
	}
	var body io.Reader
	up := &upload{s: s, account: account}
	if r.Method != "GET" && r.Method != "HEAD" && r.ContentLength != 0 {
		up.r = http.MaxBytesReader(w, r.Body, relayBody)
		body = up
	}
	out, err := http.NewRequestWithContext(r.Context(), r.Method, "http://device/svc/"+r.PathValue("rest"), body)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	out.URL.RawQuery = r.URL.RawQuery
	if body != nil {
		out.ContentLength = r.ContentLength
	}
	for _, h := range []string{"Range", "If-Range", "If-Modified-Since", "If-Match", "If-None-Match", "Accept", "Content-Type"} {
		if v := r.Header.Get(h); v != "" {
			out.Header.Set(h, v)
		}
	}
	// The device learns who asks: another device, or the web session.
	peer := device
	if peer == "" {
		peer = "session"
	}
	out.Header.Set(peerHeader, peer)
	resp, err := conn.RoundTrip(out)
	s.addUsage(account, month, up.n)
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

// upload throttles and counts a request body on its way to the device.
type upload struct {
	s       *accounts
	account string
	r       io.Reader
	n       int64
}

func (u *upload) Read(b []byte) (int, error) {
	if len(b) > 32<<10 {
		b = b[:32<<10]
	}
	k, err := u.r.Read(b)
	if k > 0 {
		if u.s.relayRate > 0 {
			u.s.rateWait(u.account, k)
		}
		u.n += int64(k)
	}
	return k, err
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
