package main

import (
	"bufio"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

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

func TestLoginAndShares(t *testing.T) {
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
	share := t.TempDir()
	if err := cmdShare([]string{"add", "电影", share}); err != nil {
		t.Fatal(err)
	}
	if err := cmdShare([]string{"add", "电影", share}); err == nil {
		t.Fatal("duplicate accepted")
	}
	if l := mesh.NewShares(filepath.Join(dir, "shares.json")).List(); len(l) != 1 || l[0].Path != share {
		t.Fatalf("shares %+v", l)
	}
	if err := cmdShare([]string{"remove", "电影"}); err != nil {
		t.Fatal(err)
	}
	if l := mesh.NewShares(filepath.Join(dir, "shares.json")).List(); len(l) != 0 {
		t.Fatalf("shares %+v", l)
	}
}

func TestNodeProtocol(t *testing.T) {
	srv := fakeAccounts(t)
	dir := t.TempDir()
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	done := make(chan error, 1)
	go func() { done <- cmdNode(inR, outW); outW.Close() }()
	lines := bufio.NewScanner(outR)
	next := func() map[string]json.RawMessage {
		t.Helper()
		ch := make(chan bool, 1)
		go func() { ch <- lines.Scan() }()
		select {
		case ok := <-ch:
			if !ok {
				t.Fatal("node output closed")
			}
		case <-time.After(10 * time.Second):
			t.Fatal("no node output")
		}
		var m map[string]json.RawMessage
		json.Unmarshal(lines.Bytes(), &m)
		return m
	}
	start, _ := json.Marshal(map[string]any{"server": srv.URL, "dir": dir, "credential": map[string]string{"id": testID, "credential": "apd_" + strings.Repeat("f", 64)}})
	inW.Write(append(start, '\n'))
	m := next()
	var st mesh.Status
	json.Unmarshal(m["status"], &st)
	if st.ID != testID || !strings.HasPrefix(st.Proxy, "http://127.0.0.1:") || len(st.Token) != 64 {
		t.Fatalf("status %s", m["status"])
	}
	// The proxy rejects requests without the token.
	resp, err := http.Get(st.Proxy + "/d/" + testID + "/files/")
	if err != nil || resp.StatusCode != 403 {
		t.Fatalf("no token: %v %v", resp, err)
	}
	share := t.TempDir()
	cmd, _ := json.Marshal(map[string]any{"shares": []mesh.Share{{Name: "m", Path: share}}})
	inW.Write(append(cmd, '\n'))
	for {
		m = next()
		if _, ok := m["shares"]; ok && strings.Contains(string(m["shares"]), share) {
			break
		}
	}
	inW.Write([]byte(`{"shares":[{"name":"x","path":"relative"}]}` + "\n"))
	if m = next(); m["error"] == nil {
		t.Fatalf("invalid shares accepted: %v", m)
	}
	// Download settings: applied, echoed on every line, null switches off.
	if _, on := m["cloud"]; on {
		t.Fatalf("download service on by default: %v", m)
	}
	inW.Write([]byte(`{"cloud":{"account":"pikpak","auto":"","folder":"x"}}` + "\n"))
	if m = next(); !strings.Contains(string(m["cloud"]), `"folder":"x"`) || m["status"] == nil {
		t.Fatalf("cloud not reported: %v", m)
	}
	if _, err := os.Stat(filepath.Join(dir, "cloud.json")); err != nil {
		t.Fatal(err)
	}
	inW.Write([]byte(`{"cloud":{"account":"a:b"}}` + "\n"))
	if m = next(); m["error"] == nil {
		t.Fatalf("invalid cloud accepted: %v", m)
	}
	inW.Write([]byte(`{"cloud":null}` + "\n"))
	if m = next(); m["cloud"] != nil || m["error"] != nil {
		t.Fatalf("cloud still on: %v", m)
	}
	if _, err := os.Stat(filepath.Join(dir, "cloud.json")); !os.IsNotExist(err) {
		t.Fatal("cloud.json kept")
	}
	inW.Close()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("node did not exit when stdin closed")
	}
}
