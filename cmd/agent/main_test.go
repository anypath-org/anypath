package main

import (
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"
)

func TestMedia(t *testing.T) {
	dir := t.TempDir()
	root, e := os.OpenRoot(dir)
	if e != nil {
		t.Fatal(e)
	}
	defer root.Close()
	a := Agent{root: root}
	for _, name := range []string{"clip.mp4", "test.html", ".anypath-part-123"} {
		if e := os.WriteFile(filepath.Join(dir, name), []byte("0123456789"), 0600); e != nil {
			t.Fatal(e)
		}
	}
	for _, p := range []string{"../clip.mp4", "/clip.mp4", "D:/clip.mp4", "a\\b", ".anypath-part-123", "clip.mp4", "test.html"} {
		r := httptest.NewRequest("GET", "/api/file?path="+url.QueryEscape(p), nil)
		r.Header.Set("Range", "bytes=3-5")
		w := httptest.NewRecorder()
		a.serve(w, r)
		switch p {
		case "clip.mp4":
			if w.Code != 206 || w.Body.String() != "345" {
				t.Fatal(w)
			}
		case "test.html":
			if w.Header().Get("Content-Disposition") == "" {
				t.Fatal("active content must download")
			}
		default:
			if w.Code != 404 {
				t.Fatal(p, w.Code)
			}
		}
	}
}
