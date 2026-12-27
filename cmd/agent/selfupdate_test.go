package main

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/crypto/blake2b"
)

// signer makes minisign keys and signatures in the format of the Tauri
// signer: base64 of the key or signature file.
type signer struct {
	id  [8]byte
	pub ed25519.PublicKey
	key ed25519.PrivateKey
}

func newSigner() *signer {
	s := &signer{}
	s.pub, s.key, _ = ed25519.GenerateKey(rand.Reader)
	rand.Read(s.id[:])
	return s
}

func (s *signer) public() string {
	raw := append(append([]byte("Ed"), s.id[:]...), s.pub...)
	text := "untrusted comment: minisign public key\n" + base64.StdEncoding.EncodeToString(raw) + "\n"
	return base64.StdEncoding.EncodeToString([]byte(text))
}

func (s *signer) sign(data []byte, trusted string, prehash bool) string {
	alg, msg := "Ed", data
	if prehash {
		h := blake2b.Sum512(data)
		alg, msg = "ED", h[:]
	}
	sig := ed25519.Sign(s.key, msg)
	raw := append(append([]byte(alg), s.id[:]...), sig...)
	global := ed25519.Sign(s.key, append(append([]byte{}, sig...), trusted...))
	text := "untrusted comment: signature\n" + base64.StdEncoding.EncodeToString(raw) + "\ntrusted comment: " + trusted + "\n" + base64.StdEncoding.EncodeToString(global) + "\n"
	return base64.StdEncoding.EncodeToString([]byte(text))
}

func TestMinisign(t *testing.T) {
	s := newSigner()
	data := []byte("program")
	for _, prehash := range []bool{true, false} {
		trusted, err := verifyMinisign(s.public(), s.sign(data, "timestamp:1\tfile:x\tversion:1.2.3", prehash), data)
		if err != nil || boundVersion(trusted) != "1.2.3" {
			t.Fatalf("prehash %v: %q %v", prehash, trusted, err)
		}
	}
	if _, err := verifyMinisign(s.public(), s.sign(data, "version:1", true), []byte("tampered")); err == nil {
		t.Fatal("tampered data accepted")
	}
	if _, err := verifyMinisign(newSigner().public(), s.sign(data, "version:1", true), data); err == nil {
		t.Fatal("other key accepted")
	}
	// A trusted comment changed after signing breaks the global signature.
	sig, _ := base64.StdEncoding.DecodeString(s.sign(data, "version:1", true))
	forged := base64.StdEncoding.EncodeToString([]byte(strings.Replace(string(sig), "version:1", "version:9", 1)))
	if _, err := verifyMinisign(s.public(), forged, data); err == nil {
		t.Fatal("changed trusted comment accepted")
	}
	if _, err := verifyMinisign(s.public(), "not base64!", data); err == nil {
		t.Fatal("garbage accepted")
	}
}

// The built-in key is the key of in-app updates.
func TestUpdateKeyMatchesClient(t *testing.T) {
	b, err := os.ReadFile("../../web/src-tauri/tauri.windows.conf.json")
	if err != nil {
		t.Fatal(err)
	}
	var conf struct {
		Plugins struct{ Updater struct{ Pubkey string } }
	}
	json.Unmarshal(b, &conf)
	if conf.Plugins.Updater.Pubkey == "" || conf.Plugins.Updater.Pubkey != updatePublicKey {
		t.Fatal("updatePublicKey differs from the client's updater key")
	}
}

// A release signed by the Tauri signer verifies here, when one is at hand.
func TestTauriSignature(t *testing.T) {
	file := os.Getenv("ANYPATH_SIGNED_PACKAGE")
	if file == "" {
		t.Skip("ANYPATH_SIGNED_PACKAGE not set")
	}
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	sig, _ := os.ReadFile(file + ".sig")
	trusted, err := verifyMinisign(updatePublicKey, strings.TrimSpace(string(sig)), data)
	if err != nil || boundVersion(trusted) == "" {
		t.Fatalf("%q %v", trusted, err)
	}
	t.Log(trusted)
}

func TestNewerRelease(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{{"1.0.10-beta.34", "1.0.10-beta.33", true}, {"1.0.10", "1.0.10-beta.33", true}, {"1.0.10-beta.33", "1.0.10", false},
		{"1.0.10", "1.0.10", false}, {"1.0.11-beta.1", "1.0.10", true}, {"1.0.9", "1.0.10-beta.1", false}, {"x", "1.0.0", false}} {
		if got := newerRelease(c.a, c.b); got != c.want {
			t.Errorf("%s > %s: %v", c.a, c.b, got)
		}
	}
}

func TestReleaseChannel(t *testing.T) {
	for v, want := range map[string]string{"1.0.10": "stable", "1.0.10-beta.33": "beta", "dev": "", "": ""} {
		if got := releaseChannel(v); got != want {
			t.Errorf("%q: %q", v, got)
		}
	}
}

func TestReplaceable(t *testing.T) {
	if agentTarget() == "" {
		t.Skip("the device program updates itself only on Linux")
	}
	dir := t.TempDir()
	own := filepath.Join(dir, "anypath-agent")
	os.WriteFile(own, []byte("x"), 0755)
	t.Setenv("APPIMAGE", "")
	t.Setenv("APPDIR", "")
	if err := replaceable(own); err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{"/usr/bin/anypath-agent", "/opt/AnyPath/anypath-agent", "/bin/anypath-agent"} {
		if err := replaceable(p); err == nil || !strings.Contains(err.Error(), "安装包") {
			t.Errorf("%s: %v", p, err)
		}
	}
	t.Setenv("APPIMAGE", "/home/u/AnyPath.AppImage")
	if err := replaceable(own); err == nil {
		t.Fatal("AppImage accepted")
	}
	t.Setenv("APPIMAGE", "")
	if os.Geteuid() != 0 {
		ro := filepath.Join(t.TempDir(), "ro")
		os.Mkdir(ro, 0755)
		os.WriteFile(filepath.Join(ro, "anypath-agent"), []byte("x"), 0755)
		os.Chmod(ro, 0555)
		defer os.Chmod(ro, 0755)
		if err := replaceable(filepath.Join(ro, "anypath-agent")); err == nil {
			t.Fatal("read-only directory accepted")
		}
	}
}

// channel serves agent manifests and programs like releases.anypath.org.
type channel struct {
	srv      *httptest.Server
	key      *signer
	manifest map[string]agentRelease
	files    map[string][]byte
	hits     atomic.Int32
}

func newChannel(t *testing.T) *channel {
	c := &channel{key: newSigner(), manifest: map[string]agentRelease{}, files: map[string][]byte{}}
	c.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c.hits.Add(1)
		if m, ok := c.manifest[r.URL.Path]; ok {
			json.NewEncoder(w).Encode(m)
			return
		}
		if b, ok := c.files[r.URL.Path]; ok {
			w.Write(b)
			return
		}
		http.NotFound(w, r)
	}))
	oldURL, oldKey, oldTarget, oldVersion := updatesURL, updatePublicKey, agentTarget, version
	updatesURL, updatePublicKey = c.srv.URL+"/updates", c.key.public()
	agentTarget = func() string { return "linux-x86_64" }
	t.Cleanup(func() {
		c.srv.Close()
		updatesURL, updatePublicKey, agentTarget, version = oldURL, oldKey, oldTarget, oldVersion
	})
	return c
}

// publish lists a program; bound is the version its signature names.
func (c *channel) publish(dir, ver, bound string, body []byte) {
	name := "/updates/" + dir + "/anypath-agent-" + ver + "-linux-x64"
	c.files[name] = body
	sum := sha256.Sum256(body)
	c.manifest["/updates/"+dir+"/agent-linux-x86_64.json"] = agentRelease{
		Version: ver, URL: c.srv.URL + name, Size: int64(len(body)), SHA256: hex.EncodeToString(sum[:]),
		Signature: c.key.sign(body, "timestamp:1\tfile:anypath-agent\tversion:"+bound, true),
	}
}

func agentAt(t *testing.T) string {
	path := filepath.Join(t.TempDir(), "anypath-agent")
	os.WriteFile(path, []byte("old program"), 0755)
	t.Setenv("APPIMAGE", "")
	t.Setenv("APPDIR", "")
	return path
}

func TestSelfUpdate(t *testing.T) {
	c := newChannel(t)
	path := agentAt(t)
	version = "1.0.10-beta.33"
	if _, err := selfUpdate(t.Context(), "beta", path); err == nil || !strings.Contains(err.Error(), "还没有发布") {
		t.Fatalf("empty channel: %v", err)
	}
	c.publish("windows-beta", "1.0.10-beta.33", "1.0.10-beta.33", []byte("same"))
	if got, err := selfUpdate(t.Context(), "beta", path); err != nil || got != "" {
		t.Fatalf("same version: %q %v", got, err)
	}
	// A signature bound to another version is refused.
	c.publish("windows-beta", "1.0.10-beta.34", "1.0.10-beta.20", []byte("new program"))
	if _, err := selfUpdate(t.Context(), "beta", path); err == nil {
		t.Fatal("signature of another version accepted")
	}
	// A checksum that does not match is refused.
	c.publish("windows-beta", "1.0.10-beta.34", "1.0.10-beta.34", []byte("new program"))
	m := c.manifest["/updates/windows-beta/agent-linux-x86_64.json"]
	good := m.SHA256
	m.SHA256 = strings.Repeat("0", 64)
	c.manifest["/updates/windows-beta/agent-linux-x86_64.json"] = m
	if _, err := selfUpdate(t.Context(), "beta", path); err == nil {
		t.Fatal("wrong checksum accepted")
	}
	// A program elsewhere than the channel is refused.
	m.SHA256, m.URL = good, "https://elsewhere.example/anypath-agent"
	c.manifest["/updates/windows-beta/agent-linux-x86_64.json"] = m
	if _, err := selfUpdate(t.Context(), "beta", path); err == nil {
		t.Fatal("foreign URL accepted")
	}
	if b, _ := os.ReadFile(path); string(b) != "old program" {
		t.Fatal("program changed by a refused update")
	}
	c.publish("windows-beta", "1.0.10-beta.34", "1.0.10-beta.34", []byte("new program"))
	got, err := selfUpdate(t.Context(), "beta", path)
	if err != nil || got != "1.0.10-beta.34" {
		t.Fatalf("update: %q %v", got, err)
	}
	b, _ := os.ReadFile(path)
	fi, _ := os.Stat(path)
	if string(b) != "new program" || fi.Mode().Perm() != 0755 {
		t.Fatalf("replaced %q %v", b, fi.Mode())
	}
	if entries, _ := os.ReadDir(filepath.Dir(path)); len(entries) != 1 {
		t.Fatalf("left-overs %v", entries)
	}
	// Never downgrades.
	version = "1.0.11"
	c.publish("windows", "1.0.10", "1.0.10", []byte("older"))
	if got, err := selfUpdate(t.Context(), "stable", path); err != nil || got != "" {
		t.Fatalf("downgrade: %q %v", got, err)
	}
}

func TestUpdateCommand(t *testing.T) {
	c := newChannel(t)
	path := agentAt(t)
	defer func(f func() (string, error)) { executable = f }(executable)
	executable = func() (string, error) { return path, nil }
	dir := t.TempDir()
	t.Setenv("ANYPATH_DEVICE_DIR", dir)
	var out strings.Builder
	version = "dev"
	if err := cmdUpdate(nil, &out); err == nil || !strings.Contains(err.Error(), "-channel") {
		t.Fatalf("dev build: %v", err)
	}
	c.publish("windows", "1.0.10", "1.0.10", []byte("stable program"))
	if err := cmdUpdate([]string{"-channel", "stable"}, &out); err != nil || !strings.Contains(out.String(), "1.0.10") {
		t.Fatalf("update: %v %s", err, out.String())
	}
	out.Reset()
	if err := cmdUpdate([]string{"auto"}, &out); err != nil || !strings.Contains(out.String(), "关闭") {
		t.Fatalf("auto: %v %s", err, out.String())
	}
	if err := cmdUpdate([]string{"auto", "on"}, &out); err != nil || !loadAgentSettings(dir).AutoUpdate {
		t.Fatalf("auto on: %v", err)
	}
	if err := cmdUpdate([]string{"auto", "off"}, &out); err != nil || loadAgentSettings(dir).AutoUpdate {
		t.Fatalf("auto off: %v", err)
	}
	if err := cmdUpdate([]string{"auto", "maybe"}, &out); err == nil {
		t.Fatal("bad value accepted")
	}
	out.Reset()
	executable = func() (string, error) { return "/usr/bin/anypath-agent", nil }
	if err := cmdUpdate([]string{"-channel", "stable"}, &out); err == nil || !strings.Contains(err.Error(), "安装包") {
		t.Fatalf("system path: %v", err)
	}
}

func TestSelfUpdates(t *testing.T) {
	c := newChannel(t)
	path := agentAt(t)
	defer func(f func() (string, error)) { executable = f }(executable)
	executable = func() (string, error) { return path, nil }
	defer func(a, b time.Duration) { selfFirst, selfEvery = a, b }(selfFirst, selfEvery)
	selfFirst, selfEvery = 5*time.Millisecond, 20*time.Millisecond
	dir := t.TempDir()
	version = "1.0.10-beta.33"
	c.publish("windows-beta", "1.0.10-beta.34", "1.0.10-beta.34", []byte("new program"))
	restart := make(chan string, 1)
	ctx, cancel := context.WithCancel(t.Context())
	go selfUpdates(ctx, dir, t.Logf, restart)
	time.Sleep(100 * time.Millisecond)
	if c.hits.Load() != 0 {
		t.Fatal("checked while switched off")
	}
	saveAgentSettings(dir, agentSettings{AutoUpdate: true})
	select {
	case p := <-restart:
		if p != path {
			t.Fatalf("restart %s", p)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no restart after update")
	}
	cancel()
	if b, _ := os.ReadFile(path); string(b) != "new program" {
		t.Fatal("not replaced")
	}
}
