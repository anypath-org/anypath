package config

import (
	"os"
	"path/filepath"
	"testing"
)

func write(t *testing.T, body string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "anypath.toml")
	if err := os.WriteFile(p, []byte(body), 0600); err != nil {
		t.Fatal(err)
	}
	return p
}

// The configuration file and the environment set the same keys.
func TestFileValues(t *testing.T) {
	t.Cleanup(Reset)
	secret := filepath.Join(t.TempDir(), "smtp")
	os.WriteFile(secret, []byte("s3cret\n"), 0600)
	p := write(t, `
name = "我的空间"
accounts_database = "/data/anypath.db"
smtp_port = 587
smtp_password_file = "`+secret+`"
relay_rate = 0

[[relays]]
region = "cn"
host = "relay.example.cn"
port = 443
`)
	if err := Load(p); err != nil {
		t.Fatal(err)
	}
	for key, want := range map[string]string{
		"NAME": "我的空间", "ACCOUNTS_DATABASE": "/data/anypath.db", "SMTP_PORT": "587", "RELAY_RATE": "0",
	} {
		if got := Get(key, "fallback"); got != want {
			t.Errorf("%s = %q, want %q", key, got, want)
		}
	}
	if got := Get("MISSING", "fallback"); got != "fallback" {
		t.Errorf("missing key = %q", got)
	}
	if got, err := Secret("SMTP_PASSWORD"); err != nil || got != "s3cret" {
		t.Errorf("secret from file = %q, %v", got, err)
	}
	relays := Tables("relays")
	if len(relays) != 1 || relays[0]["host"] != "relay.example.cn" || relays[0]["port"] != int64(443) {
		t.Errorf("relays = %#v", relays)
	}
}

// An environment variable wins over the same key in the file.
func TestEnvironmentWins(t *testing.T) {
	t.Cleanup(Reset)
	if err := Load(write(t, `name = "文件"`+"\nsmtp_password = \"file\"\n")); err != nil {
		t.Fatal(err)
	}
	t.Setenv("NAME", "环境")
	t.Setenv("SMTP_PASSWORD", "env")
	if got := Get("NAME", ""); got != "环境" {
		t.Errorf("NAME = %q", got)
	}
	if got, _ := Secret("SMTP_PASSWORD"); got != "env" {
		t.Errorf("SMTP_PASSWORD = %q", got)
	}
}

func TestInvalidFile(t *testing.T) {
	t.Cleanup(Reset)
	for _, body := range []string{`name = `, `nested = { a = 1 }`, `list = [1, 2]`} {
		if err := Load(write(t, body)); err == nil {
			t.Errorf("accepted %q", body)
		}
	}
	if err := Load(filepath.Join(t.TempDir(), "missing.toml")); err == nil {
		t.Error("accepted a missing file")
	}
}
