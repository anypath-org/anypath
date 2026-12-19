package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"anypath/internal/mesh"
)

const testID = "0123456789abcdef0123456789abcdef"

// outcome is how the fake space answers the third poll.
var (
	outcome  = 201
	decision atomic.Int32
)

func fakeAccounts(t *testing.T) *httptest.Server {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/device/login":
			var b map[string]string
			json.NewDecoder(r.Body).Decode(&b)
			if b["email"] != "me@example.com" || b["password"] != "secret-pass" || b["platform"] != systemPlatform(runtime.GOOS) || b["name"] != "vps" {
				http.Error(w, "邮箱或密码错误", 401)
				return
			}
			w.WriteHeader(201)
			json.NewEncoder(w).Encode(map[string]string{"id": testID, "credential": "apd_" + strings.Repeat("f", 64)})
		case "/api/device/authorize":
			var b map[string]string
			json.NewDecoder(r.Body).Decode(&b)
			if b["platform"] != systemPlatform(runtime.GOOS) || b["name"] != "vps" {
				http.Error(w, "bad", 400)
				return
			}
			w.WriteHeader(201)
			json.NewEncoder(w).Encode(map[string]any{"code": "BCDF-GHJK", "secret": strings.Repeat("a", 64), "expires_in": 600, "interval": 0})
		case "/api/device/poll":
			var b map[string]string
			json.NewDecoder(r.Body).Decode(&b)
			if b["secret"] != strings.Repeat("a", 64) {
				http.Error(w, "gone", 410)
				return
			}
			switch decision.Add(1) {
			case 1, 2:
				w.WriteHeader(202)
			default:
				if outcome == 201 {
					w.WriteHeader(201)
					json.NewEncoder(w).Encode(map[string]string{"id": testID, "credential": "apd_" + strings.Repeat("f", 64)})
					return
				}
				http.Error(w, "no", outcome)
			}
		case "/api/mesh/join":
			http.Error(w, "disabled", 503)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(s.Close)
	return s
}

func TestLogin(t *testing.T) {
	srv := fakeAccounts(t)
	dir := t.TempDir()
	t.Setenv("ANYPATH_DEVICE_DIR", dir)
	var out strings.Builder
	if err := cmdLogin([]string{"-password", "-server", srv.URL, "-name", "vps"}, strings.NewReader("me@example.com\nwrong\n"), &out); err == nil {
		t.Fatal("wrong password accepted")
	}
	if err := cmdLogin([]string{"-password", "-server", srv.URL, "-name", "vps"}, strings.NewReader("me@example.com\nsecret-pass\n"), &out); err != nil {
		t.Fatal(err)
	}
	c, err := mesh.LoadCredential(dir)
	if err != nil || c.ID != testID || c.Server != srv.URL {
		t.Fatalf("credential %+v %v", c, err)
	}
	b, _ := os.ReadFile(filepath.Join(dir, "device.json"))
	if strings.Contains(string(b), "secret-pass") {
		t.Fatal("password stored")
	}
	if err := cmdLogin([]string{"-server", srv.URL}, strings.NewReader(""), &out); err == nil {
		t.Fatal("second login accepted")
	}
}

func TestBrowserLogin(t *testing.T) {
	pollFloor = 5 * time.Millisecond
	srv := fakeAccounts(t)
	for _, c := range []struct {
		status int
		want   string
	}{{403, "拒绝"}, {410, "过期"}, {201, ""}} {
		dir := t.TempDir()
		t.Setenv("ANYPATH_DEVICE_DIR", dir)
		outcome = c.status
		decision.Store(0)
		var out strings.Builder
		err := cmdLogin([]string{"-server", srv.URL + "/", "-name", "vps"}, strings.NewReader(""), &out)
		if !strings.Contains(out.String(), srv.URL+"/device?code=BCDF-GHJK") || !strings.Contains(out.String(), "BCDF-GHJK（") {
			t.Fatalf("no link: %q", out.String())
		}
		cred, loadErr := mesh.LoadCredential(dir)
		if c.want != "" {
			if err == nil || !strings.Contains(err.Error(), c.want) || loadErr == nil {
				t.Fatalf("%d: %v, credential %v", c.status, err, loadErr)
			}
			continue
		}
		if err != nil || loadErr != nil || cred.ID != testID || cred.Server != srv.URL {
			t.Fatalf("approved: %v %+v %v", err, cred, loadErr)
		}
		if !strings.Contains(out.String(), "已登录") {
			t.Fatalf("output %q", out.String())
		}
	}
}

func TestBrowserLoginOldSpace(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	t.Cleanup(srv.Close)
	t.Setenv("ANYPATH_DEVICE_DIR", t.TempDir())
	var out strings.Builder
	err := cmdLogin([]string{"-server", srv.URL, "-name", "vps"}, strings.NewReader(""), &out)
	if err == nil || !strings.Contains(err.Error(), "-password") {
		t.Fatalf("old space: %v", err)
	}
}

// 设备程序上报运行系统
func TestSystemPlatform(t *testing.T) {
	for goos, want := range map[string]string{"linux": "linux", "darwin": "macos", "windows": "windows", "freebsd": "server", "": "server"} {
		if got := systemPlatform(goos); got != want {
			t.Errorf("%q: %q, want %q", goos, got, want)
		}
	}
}
