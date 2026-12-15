package mesh

import (
	"strings"
	"testing"
	"time"
)

func TestSessionRevoked(t *testing.T) {
	f := newFakeServer(t, "")
	dir := t.TempDir()
	got := make(chan Report, 4)
	s, first, err := Open(Start{Server: f.URL, Dir: dir, Credential: &Credential{ID: strings.Repeat("b", 32), Credential: "apd_unknown"}}, func(r Report) { got <- r })
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if first.Status == nil || first.Status.ID != strings.Repeat("b", 32) {
		t.Fatalf("first report %+v", first)
	}
	select {
	case <-s.Done():
	case <-time.After(10 * time.Second):
		t.Fatal("revoked session kept running")
	}
	if !s.Last().Revoked || !(<-got).Revoked {
		t.Fatalf("last report %+v", s.Last())
	}
	if _, _, err := Open(Start{Server: f.URL, Dir: "relative"}, nil); err == nil {
		t.Fatal("relative directory accepted")
	}
}
