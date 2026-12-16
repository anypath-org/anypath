package plugins

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
)

// releases serves program files as if from releases.anypath.org.
type releases struct {
	files map[string][]byte
	hits  atomic.Int32
	hold  chan struct{} // when set, a download waits until it is closed
	cut   atomic.Int32  // drops this many responses after half of the body
	fail  atomic.Int32  // answers this many requests with 503
	seen  sync.Map      // Range headers received
	srv   *httptest.Server
}

func newReleases(t *testing.T) *releases {
	r := &releases{files: map[string][]byte{}}
	r.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		r.hits.Add(1)
		b, ok := r.files[req.URL.Path]
		if !ok {
			http.NotFound(w, req)
			return
		}
		if r.hold != nil {
			<-r.hold
		}
		if r.fail.Add(-1) >= 0 {
			http.Error(w, "busy", 503)
			return
		}
		if rng := req.Header.Get("Range"); rng != "" {
			r.seen.Store(rng, true)
			var from int
			if _, err := fmt.Sscanf(rng, "bytes=%d-", &from); err != nil || from > len(b) {
				http.Error(w, "range", 416)
				return
			}
			w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", from, len(b)-1, len(b)))
			w.WriteHeader(206)
			b = b[from:]
		}
		if r.cut.Add(-1) >= 0 {
			// Like a reset connection: the declared length never arrives.
			w.Header().Set("Content-Length", strconv.Itoa(len(b)))
			w.Write(b[:len(b)/2])
			w.(http.Flusher).Flush()
			panic(http.ErrAbortHandler)
		}
		w.Write(b)
	}))
	t.Cleanup(r.srv.Close)
	return r
}

// client sends every request to the test server.
func (r *releases) client() *http.Client {
	u, _ := url.Parse(r.srv.URL)
	return &http.Client{Transport: roundTrip(func(req *http.Request) (*http.Response, error) {
		req = req.Clone(req.Context())
		req.URL.Scheme, req.URL.Host = u.Scheme, u.Host
		return http.DefaultTransport.RoundTrip(req)
	})}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func programManifest(id string, body []byte, services ...string) map[string]any {
	m := nativeManifest(id, services...)
	sum := sha256.Sum256(body)
	m["programs"] = map[string]any{Target(): map[string]any{
		"url": ProgramPrefix + id + "/1.0.0/" + Target(), "size": len(body), "sha256": hex.EncodeToString(sum[:]),
	}}
	return m
}

func TestFetch(t *testing.T) {
	if Target() == "" {
		t.Skip("no program target for this platform")
	}
	s := newSigner(t)
	trust(t, s.fp)
	rel := newReleases(t)
	body := []byte("#!/bin/sh\necho ok\n")
	v, err := Verify(s.pack(t, programManifest("org.example.fetch", body)))
	if err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	path := "/plugins/org.example.fetch/1.0.0/" + Target()

	// 程序被篡改：served bytes differ from the signed digest.
	rel.files[path] = []byte("#!/bin/sh\necho evil\n")
	if _, err := Fetch(t.Context(), rel.client(), root, v); err == nil {
		t.Fatal("tampered program accepted")
	}
	if _, err := os.Stat(ProgramPath(root, &v.Manifest)); !os.IsNotExist(err) {
		t.Fatal("tampered program saved")
	}
	entries, _ := os.ReadDir(programDir(root, v))
	if len(entries) != 0 {
		t.Fatalf("leftover files %v", entries)
	}

	rel.files[path] = body
	got, err := Fetch(t.Context(), rel.client(), root, v)
	if err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(got); string(b) != string(body) {
		t.Fatal("program content")
	}
	if fi, _ := os.Stat(got); fi.Mode()&0100 == 0 {
		t.Fatal("program not executable")
	}
	hits := rel.hits.Load()
	if _, err := Fetch(t.Context(), rel.client(), root, v); err != nil || rel.hits.Load() != hits {
		t.Fatal("verified program downloaded again")
	}
	// A program changed on disk is downloaded again.
	os.WriteFile(got, []byte("changed"), 0755)
	if _, err := Fetch(t.Context(), rel.client(), root, v); err != nil || rel.hits.Load() != hits+1 {
		t.Fatal("changed program kept")
	}
}

// A connection that drops is resumed where it stopped.
func TestFetchResume(t *testing.T) {
	if Target() == "" {
		t.Skip("no program target for this platform")
	}
	s := newSigner(t)
	trust(t, s.fp)
	rel := newReleases(t)
	body := bytes.Repeat([]byte("0123456789abcdef"), 4096)
	v, err := Verify(s.pack(t, programManifest("org.example.resume", body)))
	if err != nil {
		t.Fatal(err)
	}
	rel.files["/plugins/org.example.resume/1.0.0/"+Target()] = body
	root := t.TempDir()
	rel.cut.Store(2)
	got, err := Fetch(t.Context(), rel.client(), root, v)
	if err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(got); !bytes.Equal(b, body) {
		t.Fatal("program content")
	}
	for _, want := range []string{"bytes=32768-", "bytes=49152-"} {
		if _, ok := rel.seen.Load(want); !ok {
			t.Fatalf("no request with Range %s", want)
		}
	}
	// A server that keeps dropping the connection ends the attempt.
	os.Remove(got)
	rel.cut.Store(1000)
	if _, err := Fetch(t.Context(), rel.client(), root, v); err == nil || errors.Is(err, ErrProgram) {
		t.Fatalf("endless drops: %v", err)
	}
	if entries, _ := os.ReadDir(programDir(root, v)); len(entries) != 0 {
		t.Fatalf("leftover files %v", entries)
	}
}

func programDir(root string, v *Verified) string {
	p := ProgramPath(root, &v.Manifest)
	return p[:len(p)-len(Target())]
}
