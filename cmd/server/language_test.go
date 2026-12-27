package main

import (
	"os"
	"regexp"
	"strings"
	"testing"
	"time"
)

// The tests read the Chinese texts, whatever the language of the computer.
func TestMain(m *testing.M) {
	os.Setenv("LC_ALL", "zh_CN.UTF-8")
	os.Exit(m.Run())
}

func TestEnglishLetters(t *testing.T) {
	f := newAccountsFixture(t)
	u := f.user("10.0.0.1")
	english := []string{"Accept-Language", "en-US,en;q=0.9,zh;q=0.5"}
	send := func(purpose, email string) sentMail {
		t.Helper()
		if c, b, _ := u.do("POST", "/api/account/code", `{"email":"`+email+`","purpose":"`+purpose+`"}`, english...); c != 204 {
			t.Fatal(purpose, c, b)
		}
		f.advance(61 * time.Second)
		return f.mail.last(t, email)
	}
	m := send("register", "new@example.com")
	if !strings.HasPrefix(m.subject, "AnyPath code: ") || !strings.Contains(m.body, "You are creating an account") {
		t.Error(m)
	}
	u.register("owner@example.com", "correct horse battery")
	if m := send("register", "owner@example.com"); m.subject != "AnyPath registration" {
		t.Error(m)
	}
	if m := send("reset", "owner@example.com"); !strings.Contains(m.body, "resetting your password") {
		t.Error(m)
	}
	// The space's own name is kept; the rest is English.
	subject, text := f.svc.deviceLetter(true, "VPS", "linux", "10.0.0.9", f.clock)
	rest := strings.ReplaceAll(subject+text, f.svc.name, "")
	if regexp.MustCompile(`\p{Han}`).MatchString(rest) || !strings.Contains(text, "IP address: 10.0.0.9\n\nIf this") {
		t.Error(subject, text)
	}
}
