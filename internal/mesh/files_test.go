package mesh

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func get(t *testing.T, h http.Handler, target string, header ...string) *http.Response {
	t.Helper()
	r := httptest.NewRequest("GET", target, nil)
	for i := 0; i+1 < len(header); i += 2 {
		r.Header.Set(header[i], header[i+1])
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w.Result()
}

func fixture(t *testing.T) (string, string) {
	dir := t.TempDir()
	share := filepath.Join(dir, "movies")
	outside := filepath.Join(dir, "secret")
	os.MkdirAll(filepath.Join(share, "sub"), 0700)
	os.MkdirAll(outside, 0700)
	data := make([]byte, 2000)
	for i := range data {
		data[i] = byte(i % 251)
	}
	os.WriteFile(filepath.Join(share, "video.mp4"), data, 0600)
	os.WriteFile(filepath.Join(share, "sub", "a.txt"), []byte("a"), 0600)
	os.WriteFile(filepath.Join(outside, "key.txt"), []byte("secret"), 0600)
	os.Symlink(outside, filepath.Join(share, "escape"))
	os.Symlink(filepath.Join(outside, "key.txt"), filepath.Join(share, "key-link.txt"))
	return share, outside
}

func TestFilesRange(t *testing.T) {
	share, _ := fixture(t)
	h := Files(func() []Share { return []Share{{"电影", share}} })
	resp := get(t, h, "/")
	var roots []entry
	json.NewDecoder(resp.Body).Decode(&roots)
	if len(roots) != 1 || roots[0].Name != "电影" || !roots[0].Dir {
		t.Fatalf("roots %+v", roots)
	}
	resp = get(t, h, "/电影/video.mp4", "Range", "bytes=1000-")
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != 206 || len(body) != 1000 || body[0] != byte(1000%251) {
		t.Fatalf("range status %d len %d", resp.StatusCode, len(body))
	}
	resp = get(t, h, "/电影/")
	var items []entry
	json.NewDecoder(resp.Body).Decode(&items)
	names := []string{}
	for _, e := range items {
		names = append(names, e.Name)
	}
	// Directories first; the symlinked directory is listed but cannot be entered.
	if len(items) < 2 || !items[0].Dir || items[len(items)-1].Name != "video.mp4" || items[len(items)-1].Size != 2000 {
		t.Fatalf("listing %v", names)
	}
}

func TestFilesEscape(t *testing.T) {
	share, _ := fixture(t)
	h := Files(func() []Share { return []Share{{"m", share}} })
	for _, p := range []string{"/m/../secret/key.txt", "/m/escape/key.txt", "/m/key-link.txt", "/m/./video.mp4"} {
		resp := get(t, h, p)
		if resp.StatusCode != 403 && resp.StatusCode != 404 {
			t.Errorf("%s: status %d", p, resp.StatusCode)
		}
		b, _ := io.ReadAll(resp.Body)
		if string(b) == "secret" {
			t.Errorf("%s leaked a file outside the share", p)
		}
	}
	if resp := get(t, h, "/m/escape/key.txt"); resp.StatusCode != 403 {
		t.Errorf("symlink escape status %d, want 403", resp.StatusCode)
	}
	r := httptest.NewRequest("POST", "/m/video.mp4", nil)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 405 {
		t.Errorf("POST status %d", w.Code)
	}
}

func TestFilesNothingShared(t *testing.T) {
	h := Files(func() []Share { return nil })
	resp := get(t, h, "/")
	var roots []entry
	json.NewDecoder(resp.Body).Decode(&roots)
	if len(roots) != 0 {
		t.Fatalf("roots %+v", roots)
	}
	if resp := get(t, h, "/anything/file"); resp.StatusCode != 404 {
		t.Fatalf("status %d", resp.StatusCode)
	}
}

func TestShares(t *testing.T) {
	dir := t.TempDir()
	s := NewShares(filepath.Join(dir, "conf", "shares.json"))
	if len(s.List()) != 0 {
		t.Fatal("expected no shares")
	}
	for _, bad := range [][]Share{
		{{"a", "relative"}},
		{{"a", filepath.Join(dir, "missing")}},
		{{"", dir}},
		{{"a/b", dir}},
		{{"..", dir}},
		{{"a", dir}, {"a", dir}},
	} {
		if s.Save(bad) == nil {
			t.Errorf("accepted %+v", bad)
		}
	}
	if err := s.Save([]Share{{"Home", dir}}); err != nil {
		t.Fatal(err)
	}
	if l := s.List(); len(l) != 1 || l[0].Name != "Home" {
		t.Fatalf("list %+v", l)
	}
	info, _ := os.Stat(filepath.Join(dir, "conf", "shares.json"))
	if info.Mode().Perm() != 0600 {
		t.Fatalf("mode %v", info.Mode())
	}
}
