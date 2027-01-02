// Package plugins installs and runs native plugins: signed packages whose
// programs run on desktops and servers next to the device program
// (docs/decisions/0011-plugin-boundary.md). Only packages signed by a trusted
// publisher are accepted; the web host verifies them too, but nothing it
// hands over is trusted without verifying again here.
package plugins

import (
	"bytes"
	"compress/gzip"
	"crypto/ecdsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"unicode/utf8"
)

// Official is the fingerprint of the official plugin publisher, the same as
// businessPublisher in web/src/platform/sdk.ts.
const Official = "fd499c34a579c7d804982c828b335f8e33a7859587d34ad2dc21ce800910344e"

// testPublisher may be set at link time for test builds:
// -ldflags "-X anypath/internal/plugins.testPublisher=<fingerprint>".
// Release builds leave it empty.
var testPublisher string

// Trusted reports whether native plugins of a publisher may be installed.
var Trusted = func(fingerprint string) bool {
	return fingerprint == Official || (testPublisher != "" && fingerprint == testPublisher)
}

// ProgramPrefix is the only place programs are downloaded from.
const ProgramPrefix = "https://releases.anypath.org/plugins/"

// Targets a native plugin may ship programs for.
var Targets = []string{"windows-x64", "macos-arm64", "macos-x64", "linux-x64", "linux-arm64"}

// Target is the program target of this device, or "" when unsupported.
func Target() string {
	return targetOf(runtime.GOOS, runtime.GOARCH)
}

func targetOf(goos, goarch string) string {
	sys := map[string]string{"windows": "windows", "darwin": "macos", "linux": "linux"}[goos]
	arch := map[string]string{"amd64": "x64", "arm64": "arm64"}[goarch]
	t := sys + "-" + arch
	for _, v := range Targets {
		if v == t {
			return t
		}
	}
	return ""
}

// Package is the signed envelope shared with the web host.
type Package struct {
	Publisher string `json:"publisher"`
	Payload   string `json:"payload"`
	Signature string `json:"signature"`
}

// Program is one target's executable.
type Program struct {
	URL    string `json:"url"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
}

// Hotkey is a global hotkey: an action and its default key. The host of the
// page registers it and sends presses to /local/hotkey.
type Hotkey struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Key   string `json:"key"`
}

// Manifest of a native plugin.
type Manifest struct {
	APIVersion   int                `json:"apiVersion"`
	View         string             `json:"view"`
	ID           string             `json:"id"`
	Name         string             `json:"name"`
	Version      string             `json:"version"`
	Description  string             `json:"description"`
	Permissions  []string           `json:"permissions"`
	Platforms    []string           `json:"platforms,omitempty"`
	Engines      map[string]string  `json:"engines,omitempty"`
	Summary      *string            `json:"summary,omitempty"` // one line for the plugin center
	Changelog    string             `json:"changelog,omitempty"`
	Icon         string             `json:"icon,omitempty"`
	HTML         string             `json:"html"`
	HTMLGzip     []byte             `json:"htmlGzip,omitempty"` // a large page; Verify unfolds it into HTML
	Services     []string           `json:"services,omitempty"`
	Programs     map[string]Program `json:"programs"`
	Architecture []string           `json:"architectures,omitempty"`
	// Replaces lists plugins of the same publisher this one takes over; it
	// inherits their private data (openspec merge-file-plugins).
	Replaces []string `json:"replaces,omitempty"`
	// Network tells that the program uses the internet, so the user may
	// choose a proxy for it (openspec plugin-proxy).
	Network bool     `json:"network,omitempty"`
	Hotkeys []Hotkey `json:"hotkeys,omitempty"`
	// Locales has the words above in other languages, by language tag.
	Locales map[string]Locale `json:"locales,omitempty"`
}

// Locale is what a manifest says in another language; what is missing keeps
// the original.
type Locale struct {
	Name        *string           `json:"name,omitempty"`
	Description *string           `json:"description,omitempty"`
	Summary     *string           `json:"summary,omitempty"`
	Changelog   *string           `json:"changelog,omitempty"`
	Hotkeys     map[string]string `json:"hotkeys,omitempty"`
}

// Title is the plugin's name on a command line.
func (m Manifest) Title(english bool) string {
	if name := m.Locales["en"].Name; english && name != nil {
		return *name
	}
	return m.Name
}

// Verified is a package whose signature and manifest were checked.
type Verified struct {
	Manifest    Manifest
	Package     Package
	Fingerprint string
}

var (
	idPattern      = regexp.MustCompile(`^([a-z][a-z0-9-]*\.)+[a-z][a-z0-9-]*$`)
	versionPattern = regexp.MustCompile(`^((0|[1-9]\d{0,6})\.){2}(0|[1-9]\d{0,6})$`)
	servicePattern = regexp.MustCompile(`^[a-z][a-z0-9-]{1,31}$`)
	hashPattern    = regexp.MustCompile(`^[0-9a-f]{64}$`)
	scriptSrc      = regexp.MustCompile(`(?i)<script\b[^>]*\bsrc\s*=`)
	unsafeText     = regexp.MustCompile("[\x00-\x1f‪-‮⁦-⁩]")
	localePattern  = regexp.MustCompile(`^[a-z]{2}(-[A-Z]{2})?$`)
	hotkeyPattern  = regexp.MustCompile(`^[a-z][a-z0-9-]{0,31}$`)
	keyPattern     = regexp.MustCompile(`^([A-Z0-9]|F[1-9]|F1[0-2])$`)
	programPath    = regexp.MustCompile(`^[A-Za-z0-9._/-]+$`)
)

// Reserved service names that plugins cannot declare.
var Reserved = map[string]bool{"info": true}

// ValidService reports whether a plugin may publish a service under name.
func ValidService(name string) bool {
	return servicePattern.MatchString(name) && !Reserved[name]
}

var errManifest = errors.New("不兼容的插件清单")

func text(s string, n int) bool {
	return strings.TrimSpace(s) != "" && utf8.RuneCountInString(s) <= n && !unsafeText.MatchString(s)
}

func decode(s string, limit int) ([]byte, error) {
	if s == "" || len(s) > limit {
		return nil, errors.New("无效插件包")
	}
	b, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		return nil, errors.New("无效插件包")
	}
	return b, nil
}

// Verify checks the envelope signature, the publisher and the manifest of a
// native plugin.
func Verify(p Package) (*Verified, error) {
	pub, err := decode(p.Publisher, 65536)
	if err != nil {
		return nil, err
	}
	payload, err := decode(p.Payload, 2_200_000)
	if err != nil {
		return nil, err
	}
	sig, err := decode(p.Signature, 65536)
	if err != nil {
		return nil, err
	}
	key, err := x509.ParsePKIXPublicKey(pub)
	ec, ok := key.(*ecdsa.PublicKey)
	if err != nil || !ok || ec.Curve.Params().Name != "P-256" || len(sig) != 64 {
		return nil, errors.New("插件签名无效")
	}
	digest := sha256.Sum256(payload)
	r, s := new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])
	if !ecdsa.Verify(ec, digest[:], r, s) {
		return nil, errors.New("插件签名无效")
	}
	sum := sha256.Sum256(pub)
	fingerprint := hex.EncodeToString(sum[:])
	if !utf8.Valid(payload) {
		return nil, errManifest
	}
	var m Manifest
	if err := strictDecode(payload, &m); err != nil {
		return nil, errManifest
	}
	if m.View != "native" {
		return nil, errors.New("不是原生插件")
	}
	if err := unfold(&m); err != nil {
		return nil, err
	}
	if err := validate(&m); err != nil {
		return nil, err
	}
	if !Trusted(fingerprint) {
		return nil, errors.New("原生插件只接受官方发布者")
	}
	return &Verified{Manifest: m, Package: p, Fingerprint: fingerprint}, nil
}

const pageLimit = 512 << 10

func unfold(m *Manifest) error {
	if m.HTMLGzip == nil {
		return nil
	}
	r, err := gzip.NewReader(bytes.NewReader(m.HTMLGzip))
	if err != nil || m.HTML != "" {
		return errManifest
	}
	b, err := io.ReadAll(io.LimitReader(r, pageLimit+1))
	if err != nil || !utf8.Valid(b) {
		return errManifest
	}
	m.HTML, m.HTMLGzip = string(b), nil
	return nil
}

func strictDecode(b []byte, v any) error {
	d := json.NewDecoder(strings.NewReader(string(b)))
	d.DisallowUnknownFields()
	return d.Decode(v)
}

// validHotkeys applies the rules of the page (web/src/platform/sdk.ts).
func validHotkeys(list []Hotkey) bool {
	if len(list) == 0 || len(list) > 8 {
		return false
	}
	seen := map[string]bool{}
	for _, h := range list {
		if !hotkeyPattern.MatchString(h.ID) || seen[h.ID] || !text(h.Title, 24) || !validKey(h.Key) {
			return false
		}
		seen[h.ID] = true
	}
	return true
}

// validLocales applies the rules of the page (web/src/platform/sdk.ts).
func validLocales(all map[string]Locale) bool {
	if len(all) == 0 || len(all) > 8 {
		return false
	}
	fits := func(s *string, n int) bool { return s == nil || text(*s, n) }
	for tag, l := range all {
		if !localePattern.MatchString(tag) || !fits(l.Name, 32) || !fits(l.Description, 280) || !fits(l.Summary, 60) || !fits(l.Changelog, 1024) || len(l.Hotkeys) > 8 {
			return false
		}
		for id, title := range l.Hotkeys {
			if !hotkeyPattern.MatchString(id) || !text(title, 40) {
				return false
			}
		}
	}
	return true
}

// validKey accepts keys like Ctrl+Alt+P: a letter, digit or F1–F12 with
// Ctrl, Alt or Mod, so that a plugin cannot take plain typing.
func validKey(key string) bool {
	parts := strings.Split(key, "+")
	last := len(parts) - 1
	if len(key) > 40 || !keyPattern.MatchString(parts[last]) {
		return false
	}
	used, strong := map[string]bool{}, false
	for _, p := range parts[:last] {
		if used[p] || (p != "Ctrl" && p != "Alt" && p != "Shift" && p != "Mod") {
			return false
		}
		used[p] = true
		strong = strong || p != "Shift"
	}
	return strong
}

func validate(m *Manifest) error {
	if m.APIVersion != 1 || !text(m.ID, 80) || !idPattern.MatchString(m.ID) ||
		!text(m.Name, 24) || !text(m.Description, 140) || !versionPattern.MatchString(m.Version) ||
		(m.Summary != nil && !text(*m.Summary, 40)) ||
		(m.Changelog != "" && !text(m.Changelog, 512)) ||
		(m.Locales != nil && !validLocales(m.Locales)) ||
		strings.TrimSpace(m.HTML) == "" || len(m.HTML) > pageLimit || scriptSrc.MatchString(m.HTML) {
		return errManifest
	}
	// The view may keep data, on this device or synced, and call the services
	// the plugin publishes.
	asks := map[string]bool{}
	for _, k := range m.Permissions {
		if !slices.Contains([]string{"storage", "services", "hotkeys", "notifications", "sync", "secret"}, k) || asks[k] {
			return errManifest
		}
		asks[k] = true
	}
	if asks["services"] && len(m.Services) == 0 {
		return errManifest
	}
	if asks["hotkeys"] != (m.Hotkeys != nil) || (m.Hotkeys != nil && !validHotkeys(m.Hotkeys)) {
		return errManifest
	}
	if m.Replaces != nil && (len(m.Replaces) == 0 || len(m.Replaces) > 4) {
		return errManifest
	}
	replaced := map[string]bool{}
	for _, id := range m.Replaces {
		if !text(id, 80) || !idPattern.MatchString(id) || id == m.ID || replaced[id] {
			return errManifest
		}
		replaced[id] = true
	}
	if len(m.Services) > 8 {
		return errManifest
	}
	seen := map[string]bool{}
	for _, s := range m.Services {
		if !ValidService(s) || seen[s] {
			return errors.New("服务名无效：" + s)
		}
		seen[s] = true
	}
	if len(m.Programs) == 0 {
		return errManifest
	}
	for t, p := range m.Programs {
		known := false
		for _, v := range Targets {
			known = known || v == t
		}
		rest, ok := strings.CutPrefix(p.URL, ProgramPrefix)
		if !known || !ok || !programPath.MatchString(rest) || strings.Contains(rest, "..") ||
			p.Size <= 0 || p.Size > 1<<30 || !hashPattern.MatchString(p.SHA256) {
			return errors.New("插件程序地址或摘要无效")
		}
	}
	return nil
}

// Asks reports whether the plugin asks for permission k.
func (m *Manifest) Asks(k string) bool { return slices.Contains(m.Permissions, k) }

// Program is the executable for this device, if the plugin ships one.
func (m *Manifest) Program() (Program, bool) {
	p, ok := m.Programs[Target()]
	return p, ok
}

// ValidVersion reports whether s is a plugin version.
func ValidVersion(s string) bool { return versionPattern.MatchString(s) }

// Compare orders two plugin versions.
func Compare(a, b string) int {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < 3 && i < len(x) && i < len(y); i++ {
		p, q := atoi(x[i]), atoi(y[i])
		if p != q {
			if p < q {
				return -1
			}
			return 1
		}
	}
	return 0
}

func atoi(s string) int {
	n := 0
	for _, c := range s {
		n = n*10 + int(c-'0')
	}
	return n
}
