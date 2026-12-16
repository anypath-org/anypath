package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"anypath/internal/mesh"
)

const testID = "0123456789abcdef0123456789abcdef"

func fakeAccounts(t *testing.T) *httptest.Server {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/device/login":
			var b map[string]string
			json.NewDecoder(r.Body).Decode(&b)
			if b["email"] != "me@example.com" || b["password"] != "secret-pass" || b["platform"] != "server" || b["name"] != "vps" {
				http.Error(w, "邮箱或密码错误", 401)
				return
			}
			w.WriteHeader(201)
			json.NewEncoder(w).Encode(map[string]string{"id": testID, "credential": "apd_" + strings.Repeat("f", 64)})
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
	if err := cmdLogin([]string{"-server", srv.URL, "-name", "vps"}, strings.NewReader("me@example.com\nwrong\n"), &out); err == nil {
		t.Fatal("wrong password accepted")
	}
	if err := cmdLogin([]string{"-server", srv.URL, "-name", "vps"}, strings.NewReader("me@example.com\nsecret-pass\n"), &out); err != nil {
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

