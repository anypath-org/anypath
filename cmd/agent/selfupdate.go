package main

import (
	"anypath/internal/language"
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"

	"golang.org/x/crypto/blake2b"
)

// Updates of a standalone anypath-agent on Linux servers
// (openspec/changes/agent-self-update). Releases are signed with the key of
// in-app updates; the signature names the version it was made for.
//
//	anypath-agent version
//	anypath-agent update [-channel stable|beta]
//	anypath-agent update auto [on|off]

// version is set at build time: -ldflags "-X main.version=X.Y.Z".
var version = "dev"

// updatePublicKey is plugins.updater.pubkey of web/src-tauri/tauri.windows.conf.json.
var updatePublicKey = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IERBRjAzMTgxNkQ3REE3OEMKUldTTXAzMXRnVEh3MmdKUlR3RDVRUy9uL2Z3bHZGdTV3UU5yU1NFc3ZFVTlCd3FhS3V2ZUVnbzAK"

var (
	updatesURL   = "https://releases.anypath.org/updates"
	updateClient = &http.Client{Timeout: 10 * time.Minute}
	executable   = func() (string, error) {
		p, err := os.Executable()
		if err != nil {
			return "", err
		}
		return filepath.EvalSymlinks(p)
	}
	// agentTarget names the manifest of this platform, if it has one.
	agentTarget = func() string {
		if runtime.GOOS != "linux" {
			return ""
		}
		switch runtime.GOARCH {
		case "amd64":
			return "linux-x86_64"
		case "arm64":
			return "linux-aarch64"
		}
		return ""
	}
)

// agentRelease is a channel's manifest agent-<target>.json.
type agentRelease struct {
	Version   string `json:"version"`
	URL       string `json:"url"`
	Signature string `json:"signature"`
	Size      int64  `json:"size"`
	SHA256    string `json:"sha256"`
}

var releasePattern = regexp.MustCompile(`^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})(?:-beta\.([1-9]\d?))?$`)

// parseRelease reads X.Y.Z[-beta.N] as scripts/release-version.mjs does;
// a stable release counts as beta 99, after every beta of its number.
func parseRelease(v string) ([4]int, bool) {
	m := releasePattern.FindStringSubmatch(v)
	if m == nil || m[4] == "99" {
		return [4]int{}, false
	}
	var out [4]int
	for i := range 3 {
		out[i], _ = strconv.Atoi(m[i+1])
	}
	out[3] = 99
	if m[4] != "" {
		out[3], _ = strconv.Atoi(m[4])
	}
	return out, true
}

// newerRelease tells whether a is a later release than b.
func newerRelease(a, b string) bool {
	x, okx := parseRelease(a)
	y, oky := parseRelease(b)
	if !okx || !oky {
		return false
	}
	for i := range x {
		if x[i] != y[i] {
			return x[i] > y[i]
		}
	}
	return false
}

// releaseChannel is the channel a build follows; development builds none.
func releaseChannel(v string) string {
	p, ok := parseRelease(v)
	switch {
	case !ok:
		return ""
	case p[3] != 99:
		return "beta"
	}
	return "stable"
}

// Channel directories keep the names of the first, Windows-only releases.
func channelDir(channel string) string {
	if channel == "beta" {
		return "windows-beta"
	}
	return "windows"
}

// verifyMinisign checks a Tauri signature (base64 of a minisign signature
// file) of data against a Tauri public key and returns the trusted comment.
func verifyMinisign(pub, sig string, data []byte) (string, error) {
	bad := errors.New("签名无效")
	lines := func(b64 string) []string {
		text, err := base64.StdEncoding.DecodeString(strings.TrimSpace(b64))
		if err != nil {
			return nil
		}
		return strings.Split(strings.ReplaceAll(strings.TrimSpace(string(text)), "\r", ""), "\n")
	}
	pl, sl := lines(pub), lines(sig)
	if len(pl) != 2 || len(sl) != 4 || !strings.HasPrefix(sl[2], "trusted comment: ") {
		return "", bad
	}
	key, err := base64.StdEncoding.DecodeString(pl[1])
	if err != nil || len(key) != 42 || string(key[:2]) != "Ed" {
		return "", bad
	}
	raw, err := base64.StdEncoding.DecodeString(sl[1])
	if err != nil || len(raw) != 74 || !bytes.Equal(raw[2:10], key[2:10]) {
		return "", bad
	}
	pk, signature := ed25519.PublicKey(key[10:]), raw[10:]
	msg := data
	switch string(raw[:2]) {
	case "ED":
		h := blake2b.Sum512(data)
		msg = h[:]
	case "Ed":
	default:
		return "", bad
	}
	if !ed25519.Verify(pk, msg, signature) {
		return "", bad
	}
	trusted := strings.TrimPrefix(sl[2], "trusted comment: ")
	global, err := base64.StdEncoding.DecodeString(sl[3])
	if err != nil || !ed25519.Verify(pk, append(append([]byte{}, signature...), trusted...), global) {
		return "", bad
	}
	return trusted, nil
}

// boundVersion is the version a trusted comment names.
func boundVersion(trusted string) string {
	for _, f := range strings.Split(trusted, "\t") {
		if v, ok := strings.CutPrefix(f, "version:"); ok {
			return v
		}
	}
	return ""
}

// replaceable tells whether this program may replace itself at path.
// Programs of installers (DEB, AppImage, desktop apps) update with them.
func replaceable(path string) error {
	packaged := errors.New("此设备程序随安装包安装，请通过安装包更新")
	if agentTarget() == "" {
		return errors.New("设备程序只在 Linux x64 与 arm64 上更新自己；其他平台随客户端更新")
	}
	if os.Getenv("APPIMAGE") != "" || os.Getenv("APPDIR") != "" {
		return packaged
	}
	for _, sys := range []string{"/usr/", "/bin/", "/sbin/", "/lib/", "/lib64/", "/opt/", "/snap/"} {
		if strings.HasPrefix(path, sys) {
			return packaged
		}
	}
	probe, err := os.CreateTemp(filepath.Dir(path), ".anypath-agent-*")
	if err != nil {
		return fmt.Errorf("无法写入 %s，不能更新设备程序", filepath.Dir(path))
	}
	probe.Close()
	os.Remove(probe.Name())
	return nil
}

var errNoRelease = errors.New("该渠道还没有发布设备程序")

func getJSON(ctx context.Context, url string, v any) error {
	req, _ := http.NewRequestWithContext(ctx, "GET", url, nil)
	resp, err := updateClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 404 {
		return errNoRelease
	}
	if resp.StatusCode != 200 {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(v)
}

// selfUpdate replaces the program at path with a newer release of the
// channel and returns its version, or "" when this one is current.
func selfUpdate(ctx context.Context, channel, path string) (string, error) {
	target := agentTarget()
	if target == "" {
		return "", errors.New("设备程序只在 Linux x64 与 arm64 上更新自己")
	}
	base := updatesURL + "/" + channelDir(channel) + "/"
	var rel agentRelease
	if err := getJSON(ctx, base+"agent-"+target+".json", &rel); err != nil {
		return "", fmt.Errorf("无法读取设备程序更新：%w", err)
	}
	if _, ok := parseRelease(rel.Version); !ok || rel.Size <= 0 || rel.Size > 512<<20 || !strings.HasPrefix(rel.URL, base) {
		return "", errors.New("设备程序更新清单无效")
	}
	if _, ok := parseRelease(version); ok && !newerRelease(rel.Version, version) {
		return "", nil
	}
	req, _ := http.NewRequestWithContext(ctx, "GET", rel.URL, nil)
	resp, err := updateClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("无法下载设备程序：%w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", fmt.Errorf("无法下载设备程序：HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, rel.Size+1))
	if err != nil {
		return "", fmt.Errorf("无法下载设备程序：%w", err)
	}
	sum := sha256.Sum256(data)
	if int64(len(data)) != rel.Size || hex.EncodeToString(sum[:]) != rel.SHA256 {
		return "", errors.New("设备程序校验失败，未更新")
	}
	trusted, err := verifyMinisign(updatePublicKey, rel.Signature, data)
	if err != nil {
		return "", errors.New("设备程序签名无效，未更新")
	}
	if boundVersion(trusted) != rel.Version {
		return "", errors.New("设备程序签名的版本与清单不一致，未更新")
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".anypath-agent-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return "", err
	}
	if err := tmp.Close(); err != nil {
		return "", err
	}
	if err := os.Chmod(tmp.Name(), 0755); err != nil {
		return "", err
	}
	if err := os.Rename(tmp.Name(), path); err != nil {
		return "", err
	}
	return rel.Version, nil
}

// Settings of the device program itself, in <dir>/agent.json.
type agentSettings struct {
	AutoUpdate bool `json:"autoUpdate"`
}

func loadAgentSettings(dir string) agentSettings {
	var s agentSettings
	if b, err := os.ReadFile(filepath.Join(dir, "agent.json")); err == nil {
		json.Unmarshal(b, &s)
	}
	return s
}

func saveAgentSettings(dir string, s agentSettings) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	b, _ := json.Marshal(s)
	tmp := filepath.Join(dir, "agent.json.tmp")
	if err := os.WriteFile(tmp, b, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(dir, "agent.json"))
}

const updateUsage = "用法：anypath-agent update [-channel stable|beta] | update auto [on|off]"

func cmdUpdate(args []string, stdout io.Writer) error {
	fs := flag.NewFlagSet("update", flag.ContinueOnError)
	dir := deviceDir(fs)
	channel := fs.String("channel", releaseChannel(version), language.T("更新渠道 stable 或 beta"))
	if len(args) > 0 && args[0] == "auto" {
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		st := loadAgentSettings(*dir)
		switch rest := fs.Args(); {
		case len(rest) == 0:
			language.Fprintf(stdout, "设备程序自动更新：%s\n", autoText(st.AutoUpdate))
			return nil
		case len(rest) == 1 && rest[0] == "on":
			st.AutoUpdate = true
		case len(rest) == 1 && rest[0] == "off":
			st.AutoUpdate = false
		default:
			return errors.New(updateUsage)
		}
		if err := saveAgentSettings(*dir, st); err != nil {
			return err
		}
		if st.AutoUpdate {
			language.Fprintln(stdout, "已开启设备程序自动更新：anypath-agent run 启动 1 分钟后检查一次，之后每 6 小时检查，更新后自动重启。")
		} else {
			language.Fprintln(stdout, "已关闭设备程序自动更新")
		}
		return nil
	}
	if err := fs.Parse(args); err != nil {
		return err
	}
	if fs.NArg() != 0 {
		return errors.New(updateUsage)
	}
	if *channel != "stable" && *channel != "beta" {
		return errors.New("开发构建没有对应的更新渠道，请用 -channel stable 或 -channel beta 指定")
	}
	path, err := executable()
	if err != nil {
		return err
	}
	if err := replaceable(path); err != nil {
		return err
	}
	got, err := selfUpdate(context.Background(), *channel, path)
	if err != nil {
		return err
	}
	if got == "" {
		language.Fprintf(stdout, "设备程序已是最新（%s）\n", version)
		return nil
	}
	language.Fprintf(stdout, "设备程序已从 %s 更新到 %s。正在运行的 anypath-agent run 需重启后生效，如 systemctl --user restart anypath-agent\n", version, got)
	return nil
}

// When anypath-agent run checks for a new device program, if switched on.
var (
	selfFirst = time.Minute
	selfEvery = 6 * time.Hour
)

// selfUpdates replaces this program when a newer release appears and
// asks run to restart into it.
func selfUpdates(ctx context.Context, dir string, logf func(string, ...any), restart chan<- string) {
	wait := selfFirst
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = selfEvery
		if !loadAgentSettings(dir).AutoUpdate {
			continue
		}
		channel := releaseChannel(version)
		if channel == "" {
			continue
		}
		path, err := executable()
		if err == nil {
			err = replaceable(path)
		}
		if err != nil {
			logf("设备程序自动更新：%v", err)
			continue
		}
		got, err := selfUpdate(ctx, channel, path)
		if err != nil && ctx.Err() == nil {
			logf("设备程序自动更新：%v", err)
			continue
		}
		if err == nil && got != "" {
			logf("设备程序已从 %s 更新到 %s，正在重启", version, got)
			restart <- path
			return
		}
	}
}
