package plugins

import (
	"bytes"
	"compress/gzip"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// signer signs manifests the way packages/sdk-js/sign.mjs does.
type signer struct {
	key *ecdsa.PrivateKey
	fp  string
}

func newSigner(t *testing.T) *signer {
	t.Helper()
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	der, _ := x509.MarshalPKIXPublicKey(&k.PublicKey)
	sum := sha256.Sum256(der)
	return &signer{key: k, fp: hex.EncodeToString(sum[:])}
}

func (s *signer) pack(t *testing.T, m any) Package {
	t.Helper()
	payload, _ := json.Marshal(m)
	der, _ := x509.MarshalPKIXPublicKey(&s.key.PublicKey)
	d := sha256.Sum256(payload)
	r, ss, err := ecdsa.Sign(rand.Reader, s.key, d[:])
	if err != nil {
		t.Fatal(err)
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	ss.FillBytes(sig[32:])
	return Package{
		Publisher: base64.StdEncoding.EncodeToString(der),
		Payload:   base64.StdEncoding.EncodeToString(payload),
		Signature: base64.StdEncoding.EncodeToString(sig),
	}
}

// trust makes fingerprints trusted for one test.
func trust(t *testing.T, fps ...string) {
	old := Trusted
	Trusted = func(fp string) bool {
		for _, f := range fps {
			if f == fp {
				return true
			}
		}
		return old(fp)
	}
	t.Cleanup(func() { Trusted = old })
}

func nativeManifest(id string, services ...string) map[string]any {
	progs := map[string]any{}
	for _, target := range Targets {
		progs[target] = map[string]any{"url": ProgramPrefix + id + "/1.0.0/" + target, "size": 10, "sha256": strings.Repeat("0", 64)}
	}
	return map[string]any{
		"apiVersion": 1, "view": "native", "id": id, "name": "测试", "version": "1.0.0",
		"description": "测试插件", "permissions": []string{}, "html": "<!doctype html><html><head></head><body></body></html>",
		"services": services, "programs": progs,
	}
}

func fixture(t *testing.T) (Package, string) {
	b, err := os.ReadFile("testdata/signed.json")
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Fingerprint string  `json:"fingerprint"`
		Package     Package `json:"package"`
	}
	if err := json.Unmarshal(b, &f); err != nil {
		t.Fatal(err)
	}
	return f.Package, f.Fingerprint
}

func TestVerifySignedByJS(t *testing.T) {
	p, fp := fixture(t)
	if _, err := Verify(p); err == nil || !strings.Contains(err.Error(), "官方发布者") {
		t.Fatalf("untrusted publisher accepted: %v", err)
	}
	trust(t, fp)
	v, err := Verify(p)
	if err != nil {
		t.Fatal(err)
	}
	if v.Manifest.ID != "org.example.echo" || v.Fingerprint != fp || v.Manifest.Services[0] != "echo" {
		t.Fatalf("%+v", v)
	}
	// Tampered payload: one byte of the manifest changes.
	raw, _ := base64.StdEncoding.DecodeString(p.Payload)
	bad := strings.Replace(string(raw), "1.0.0", "1.0.1", 1)
	q := p
	q.Payload = base64.StdEncoding.EncodeToString([]byte(bad))
	if _, err := Verify(q); err == nil || !strings.Contains(err.Error(), "签名无效") {
		t.Fatalf("tampered package accepted: %v", err)
	}
	q = p
	q.Signature = base64.StdEncoding.EncodeToString(make([]byte, 64))
	if _, err := Verify(q); err == nil {
		t.Fatal("zero signature accepted")
	}
}

func TestVerifyManifest(t *testing.T) {
	s := newSigner(t)
	trust(t, s.fp)
	if _, err := Verify(s.pack(t, nativeManifest("org.example.files", "files"))); err != nil {
		t.Fatal(err)
	}
	cases := map[string]func(m map[string]any){
		"web view":     func(m map[string]any) { m["view"] = "web"; delete(m, "programs"); delete(m, "services") },
		"reserved":     func(m map[string]any) { m["services"] = []string{"info"} },
		"service name": func(m map[string]any) { m["services"] = []string{"Files"} },
		"duplicate":    func(m map[string]any) { m["services"] = []string{"files", "files"} },
		"no programs":  func(m map[string]any) { m["programs"] = map[string]any{} },
		"other host": func(m map[string]any) {
			m["programs"].(map[string]any)["linux-x64"].(map[string]any)["url"] = "https://example.com/x"
		},
		"dot dot": func(m map[string]any) {
			m["programs"].(map[string]any)["linux-x64"].(map[string]any)["url"] = ProgramPrefix + "../x"
		},
		"bad digest": func(m map[string]any) { m["programs"].(map[string]any)["linux-x64"].(map[string]any)["sha256"] = "xyz" },
		"unknown target": func(m map[string]any) {
			m["programs"].(map[string]any)["freebsd-x64"] = m["programs"].(map[string]any)["linux-x64"]
		},
		"unknown key":   func(m map[string]any) { m["js"] = "x" },
		"script src":    func(m map[string]any) { m["html"] = `<script src="https://x/y.js"></script>` },
		"permission":    func(m map[string]any) { m["permissions"] = []string{"clipboard.read"} },
		"empty summary": func(m map[string]any) { m["summary"] = "" },
		"long summary":  func(m map[string]any) { m["summary"] = strings.Repeat("长", 41) },
		"long translated summary": func(m map[string]any) {
			m["locales"] = map[string]any{"en": map[string]any{"summary": strings.Repeat("x", 61)}}
		},
	}
	for name, change := range cases {
		m := nativeManifest("org.example.files", "files")
		change(m)
		if _, err := Verify(s.pack(t, m)); err == nil {
			t.Errorf("%s accepted", name)
		}
	}
	// A view that calls the services it publishes, replacing older plugins,
	// on every platform (openspec merge-file-plugins).
	merged := nativeManifest("org.example.files", "files")
	merged["permissions"] = []string{"storage", "services"}
	merged["replaces"] = []string{"org.example.fileservice"}
	merged["network"] = true
	merged["summary"] = strings.Repeat("长", 40)
	merged["locales"] = map[string]any{"en": map[string]any{"summary": strings.Repeat("x", 60)}}
	merged["platforms"] = []string{"web", "windows", "macos", "linux", "android"}
	v, err := Verify(s.pack(t, merged))
	if err != nil {
		t.Fatal(err)
	}
	if !v.Manifest.Network || len(v.Manifest.Replaces) != 1 || v.Manifest.Replaces[0] != "org.example.fileservice" {
		t.Fatalf("%+v", v.Manifest)
	}
	for name, change := range map[string]func(m map[string]any){
		"replaces itself":  func(m map[string]any) { m["replaces"] = []string{"org.example.files"} },
		"replaces bad id":  func(m map[string]any) { m["replaces"] = []string{"Files"} },
		"network not bool": func(m map[string]any) { m["network"] = "yes" },
		"replaces empty":   func(m map[string]any) { m["replaces"] = []string{} },
		"replaces twice":   func(m map[string]any) { m["replaces"] = []string{"a.b", "a.b"} },
		"calls nothing":    func(m map[string]any) { m["services"] = []string{} },
		"permission twice": func(m map[string]any) { m["permissions"] = []string{"services", "services"} },
	} {
		m := nativeManifest("org.example.files", "files")
		m["permissions"] = []string{"services"}
		change(m)
		if _, err := Verify(s.pack(t, m)); err == nil {
			t.Errorf("%s accepted", name)
		}
	}
	other := newSigner(t)
	if _, err := Verify(other.pack(t, nativeManifest("org.anypath.business.fileservice", "files"))); err == nil {
		t.Fatal("other publisher accepted")
	}
}

func TestTarget(t *testing.T) {
	for in, want := range map[[2]string]string{
		{"windows", "amd64"}: "windows-x64", {"darwin", "arm64"}: "macos-arm64", {"linux", "arm64"}: "linux-arm64",
		{"android", "arm64"}: "", {"windows", "386"}: "", {"freebsd", "amd64"}: "",
	} {
		if got := targetOf(in[0], in[1]); got != want {
			t.Errorf("%v: %q", in, got)
		}
	}
}

// Global hotkeys of a native plugin: the field and the permission come
// together (openspec screenshot-plugin).
func TestVerifyHotkeys(t *testing.T) {
	s := newSigner(t)
	trust(t, s.fp)
	key := func(id, title, key string) map[string]any {
		return map[string]any{"id": id, "title": title, "key": key}
	}
	with := func(permissions []string, hotkeys any) map[string]any {
		m := nativeManifest("org.example.shot")
		delete(m, "services")
		m["permissions"] = permissions
		if hotkeys != nil {
			m["hotkeys"] = hotkeys
		}
		return m
	}
	asks := []string{"hotkeys"}
	v, err := Verify(s.pack(t, with(asks, []any{key("region", "区域截图", "Ctrl+Alt+A"), key("long", "长截图", "Mod+Shift+F12")})))
	if err != nil {
		t.Fatal(err)
	}
	if len(v.Manifest.Hotkeys) != 2 || v.Manifest.Hotkeys[0].ID != "region" {
		t.Fatalf("%+v", v.Manifest.Hotkeys)
	}
	many := []any{}
	for i := range 9 {
		many = append(many, key("a"+string(rune('a'+i)), "动作", "Ctrl+Alt+A"))
	}
	for name, m := range map[string]map[string]any{
		"field only":      with([]string{}, []any{key("a", "动作", "Ctrl+A")}),
		"permission only": with(asks, nil),
		"empty":           with(asks, []any{}),
		"too many":        with(asks, many),
		"twice":           with(asks, []any{key("a", "动作", "Ctrl+A"), key("a", "动作", "Ctrl+B")}),
		"id":              with(asks, []any{key("Region", "动作", "Ctrl+A")}),
		"title":           with(asks, []any{key("a", strings.Repeat("长", 25), "Ctrl+A")}),
		"plain key":       with(asks, []any{key("a", "动作", "A")}),
		"only shift":      with(asks, []any{key("a", "动作", "Shift+A")}),
		"modifier twice":  with(asks, []any{key("a", "动作", "Ctrl+Ctrl+A")}),
		"unknown key":     with(asks, []any{key("a", "动作", "Ctrl+F13")}),
		"extra":           with(asks, []any{map[string]any{"id": "a", "title": "动作", "key": "Ctrl+A", "x": 1}}),
	} {
		if _, err := Verify(s.pack(t, m)); err == nil {
			t.Errorf("%s accepted", name)
		}
	}
}

// Large pages travel compressed (packages/sdk-js/sign.mjs).
func TestVerifyCompressedPage(t *testing.T) {
	s := newSigner(t)
	trust(t, s.fp)
	zip := func(b string) []byte {
		var out bytes.Buffer
		w := gzip.NewWriter(&out)
		w.Write([]byte(b))
		w.Close()
		return out.Bytes()
	}
	page := "<!doctype html><p>大</p>" + strings.Repeat("x", 300_000)
	m := nativeManifest("org.example.big")
	html := m["html"]
	delete(m, "html")
	m["htmlGzip"] = zip(page)
	v, err := Verify(s.pack(t, m))
	if err != nil || v.Manifest.HTML != page || v.Manifest.HTMLGzip != nil {
		t.Fatal(err)
	}
	for name, b := range map[string][]byte{"long": zip(strings.Repeat("x", 50<<20)), "broken": []byte("xx"), "cut": zip(page)[:40], "text": zip("\xff\xfe"), "empty": zip("")} {
		m["htmlGzip"] = b
		if _, err := Verify(s.pack(t, m)); err == nil {
			t.Error(name)
		}
	}
	m["html"], m["htmlGzip"] = html, zip(page)
	if _, err := Verify(s.pack(t, m)); err == nil {
		t.Error("both")
	}
}
