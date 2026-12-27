package plugins

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestVerifyNotifications(t *testing.T) {
	s := newSigner(t)
	trust(t, s.fp)
	with := func(permissions ...string) map[string]any {
		m := nativeManifest("org.example.mail")
		delete(m, "services")
		m["permissions"] = permissions
		return m
	}
	v, err := Verify(s.pack(t, with("notifications")))
	if err != nil || !v.Manifest.Asks("notifications") {
		t.Fatal(err)
	}
	if _, err := Verify(s.pack(t, with("sync"))); err != nil {
		t.Errorf("sync: %v", err)
	}
	for _, p := range [][]string{{"background"}, {"sync", "sync"}, {"notifications", "notifications"}} {
		if _, err := Verify(s.pack(t, with(p...))); err == nil {
			t.Errorf("%v accepted", p)
		}
	}
}

// Requests on standard output become notices of the plugin, titled by its
// manifest, while its permission stands.
func TestHostNotices(t *testing.T) {
	r := newRig(t)
	got := make(chan Notice, 64)
	r.host.OnNotice = func(n Notice) { got <- n }
	with := func(id string, permissions ...string) Installed {
		p := r.plugin(t, id)
		m := programManifest(id, r.body)
		m["permissions"] = permissions
		p.Package = r.s.pack(t, m)
		p.Notify = true
		return p
	}
	mail, quiet := with("org.example.mail", "notifications"), with("org.example.quiet")
	list := []Installed{mail, quiet}
	r.host.Switch("https://a.example", list, "")
	for _, id := range []string{"org.example.mail", "org.example.quiet"} {
		waitFor(t, id, func() bool { return state(r.host, id).State == "running" })
	}
	print := func(id, lines string) {
		t.Helper()
		resp, err := r.host.Local(context.Background(), id, "POST", "print", nil, []byte(lines))
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
	}
	next := func() Notice {
		t.Helper()
		select {
		case n := <-got:
			return n
		case <-time.After(5 * time.Second):
			t.Fatal("no notice")
			return Notice{}
		}
	}
	// Other output, broken and overlong requests are passed over.
	print("org.example.quiet", `{"notify":{"id":"a","title":"不该出现"}}`+"\n")
	print("org.example.mail", "hello\n{\"notify\":\n{\"notify\":null}\n"+
		`{"notify":{"id":"a","title":""}}`+"\n"+
		`{"notify":{"id":"a","title":"`+strings.Repeat("长", 65)+`"}}`+"\n"+
		strings.Repeat("x", 100<<10)+"\n"+
		`{"notify":{"id":"a","title":"有","en":{"title":""}}}`+"\n"+
		`{"notify":{"id":"a","title":"新邮件","body":"开会","en":{"title":"New mail","body":"开会"}}}`+"\n")
	n := next()
	if n.English == nil || *n.English != (Words{Name: mail.name(t), Title: "New mail", Body: "开会"}) {
		t.Fatalf("%+v", n.English)
	}
	n.English = nil
	if n != (Notice{Plugin: "org.example.mail", Name: mail.name(t), ID: "a", Title: "新邮件", Body: "开会"}) {
		t.Fatalf("%+v", n)
	}
	// Withdrawing the permission takes effect without a restart.
	list[0].Notify = false
	r.host.Switch("https://a.example", list, "")
	print("org.example.mail", `{"notify":{"id":"a","title":"已收回"}}`+"\n")
	time.Sleep(200 * time.Millisecond)
	list[0].Notify = true
	r.host.Switch("https://a.example", list, "")
	if n := len(starts(t, r.host, "org.example.mail")); n != 1 {
		t.Fatalf("started %d times", n)
	}
	// At most ten a minute, the first one above included.
	var many strings.Builder
	for i := range 20 {
		fmt.Fprintf(&many, `{"notify":{"id":"n%d","title":"第 %d 封"}}`+"\n", i, i)
	}
	print("org.example.mail", many.String())
	for i := range 9 {
		if n := next(); n.ID != fmt.Sprint("n", i) {
			t.Fatalf("%d: %+v", i, n)
		}
	}
	time.Sleep(200 * time.Millisecond)
	if len(got) != 0 {
		t.Fatalf("unexpected %+v", <-got)
	}
}

func (p Installed) name(t *testing.T) string {
	t.Helper()
	v, err := Verify(p.Package)
	if err != nil {
		t.Fatal(err)
	}
	return v.Manifest.Name
}

func starts(t *testing.T, h *Host, id string) []byte {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(h.DataDir("https://a.example", id), "starts"))
	if err != nil {
		t.Fatal(err)
	}
	return b
}
