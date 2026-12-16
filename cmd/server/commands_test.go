package main

import (
	"anypath/internal/config"
	"anypath/internal/mesh"
	"bytes"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// cli runs commands against the fixture's database and mesh control.
type cli struct {
	t    *testing.T
	open func() (*accounts, error)
}

func (c cli) run(stdin string, args ...string) (int, string, string) {
	c.t.Helper()
	var out, errs bytes.Buffer
	code := runCommand(args, strings.NewReader(stdin), &out, &errs, c.open)
	return code, out.String(), errs.String()
}

func TestAccountCommand(t *testing.T) {
	db := filepath.Join(t.TempDir(), "accounts.db")
	fm := &fakeMesh{}
	f := newAccountsFixture(t, noMail, func(c *accountConfig) { c.Database, c.Mesh = db, fm })
	run := cli{t, func() (*accounts, error) { return openAccounts(db, fm) }}.run

	// Passwords are never taken from the command line.
	if code, _, _ := run("", "account", "add", "a@example.com", "password1"); code != 2 {
		t.Fatal("password argument accepted", code)
	}
	if code, _, errs := run("password1\n", "account", "add", "A@Example.com"); code != 0 {
		t.Fatal("add", code, errs)
	}
	if code, _, errs := run("password1\n", "account", "add", "a@example.com"); code != 1 || !strings.Contains(errs, "已注册") {
		t.Fatal("duplicate", code, errs)
	}
	if code, _, errs := run("short\n", "account", "add", "b@example.com"); code != 1 || !strings.Contains(errs, "8 至 128") {
		t.Fatal("short password", code, errs)
	}
	if code, out, _ := run("", "account", "list"); code != 0 || !strings.Contains(out, "a@example.com") || strings.Contains(out, "b@example.com") {
		t.Fatal("list", code, out)
	}

	// The account signs in and adds a device on a space without mail.
	u := f.user("10.0.0.1")
	if c, b, _ := u.do("POST", "/api/login", `{"email":"a@example.com","password":"password1"}`); c != 200 {
		t.Fatal("login", c, b)
	}
	d := u.registerDevice("Desktop", "windows")
	_, done := f.startNode(d, 0)
	u.waitOnline(d.ID, true)

	// Reset drops sessions, device credentials, tunnels and mesh nodes.
	if code, _, errs := run("password2\n", "account", "reset", "a@example.com"); code != 0 {
		t.Fatal("reset", code, errs)
	}
	if c, _, _ := u.do("GET", "/api/session", ""); c != 401 {
		t.Fatal("session kept", c)
	}
	if c, _, _ := u.do("GET", "/api/devices", "", "Authorization", "Bearer "+d.Credential); c != 401 {
		t.Fatal("device credential kept", c)
	}
	if len(fm.accounts) != 1 {
		t.Fatal("mesh nodes kept", fm.accounts)
	}
	f.svc.sweepDevices()
	select {
	case err := <-done:
		if !errors.Is(err, mesh.ErrRevoked) {
			t.Fatal("tunnel", err)
		}
	case <-time.After(15 * time.Second):
		t.Fatal("tunnel kept")
	}
	if c, _, _ := u.do("POST", "/api/login", `{"email":"a@example.com","password":"password1"}`); c != 401 {
		t.Fatal("old password", c)
	}
	if c, _, _ := u.do("POST", "/api/login", `{"email":"a@example.com","password":"password2"}`); c != 200 {
		t.Fatal("new password", c)
	}

	// Remove deletes the account.
	if code, _, errs := run("", "account", "remove", "a@example.com"); code != 0 {
		t.Fatal("remove", code, errs)
	}
	if c, _, _ := u.do("GET", "/api/session", ""); c != 401 {
		t.Fatal("session after remove", c)
	}
	if code, _, _ := run("", "account", "remove", "a@example.com"); code != 1 {
		t.Fatal("remove missing", code)
	}
	if code, out, _ := run("", "account", "list"); code != 0 || strings.Contains(out, "a@example.com") {
		t.Fatal("list after remove", out)
	}
}

func TestCheckCommand(t *testing.T) {
	t.Cleanup(config.Reset)
	fake := &fakeHeadscale{users: map[string]string{}, nodes: map[string]hsNode{}, owner: map[string]string{}}
	api := httptest.NewServer(fake)
	defer api.Close()
	t.Setenv("ACCOUNTS_DATABASE", filepath.Join(t.TempDir(), "a.db"))
	t.Setenv("MESH_CONTROL_URL", "https://localhost")
	t.Setenv("MESH_API_URL", api.URL)
	t.Setenv("MESH_API_KEY", "api-key")
	t.Setenv("DERP_MAP_FILE", filepath.Join(t.TempDir(), "derp.yaml"))
	cfg := filepath.Join(t.TempDir(), "anypath.toml")
	os.WriteFile(cfg, []byte("name = \"测试空间\"\n[[relays]]\nregion = \"lo\"\nhost = \"localhost\"\n"), 0600)
	if err := config.Load(cfg); err != nil {
		t.Fatal(err)
	}
	var out, errs bytes.Buffer
	if code := command([]string{"check"}, strings.NewReader(""), &out, &errs); code != 0 {
		t.Fatal(code, out.String(), errs.String())
	}
	for _, want := range []string{"测试空间", "未配置发信", "设备组网", "中继 lo", "443/TCP", "3478/UDP"} {
		if !strings.Contains(out.String(), want) {
			t.Fatalf("missing %q in\n%s", want, out.String())
		}
	}
	// An incomplete control plane fails the check, though the server starts.
	t.Setenv("MESH_API_KEY", "")
	if c, err := serverSettings(); err != nil || c.Mesh != nil {
		t.Fatal("mesh with incomplete control plane", err)
	}
	out.Reset()
	if code := command([]string{"check"}, strings.NewReader(""), &out, &errs); code != 1 || !strings.Contains(out.String(), "MESH_API_KEY") {
		t.Fatal(code, out.String())
	}
	t.Setenv("MESH_API_KEY", "wrong")
	out.Reset()
	if code := command([]string{"check"}, strings.NewReader(""), &out, &errs); code != 1 || !strings.Contains(out.String(), "控制面") {
		t.Fatal(code, out.String())
	}
}
