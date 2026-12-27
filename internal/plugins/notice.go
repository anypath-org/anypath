package plugins

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"time"
	"unicode/utf8"
)

// Notice is a system notification a plugin's program asks for, by a line
// {"notify": {"id", "title", "body"}} on its standard output after the one
// with its address (openspec mail-plugin). The desktop shell shows it under
// the plugin's name, in the words of its interface's language.
type Notice struct {
	Plugin string `json:"plugin"`
	Name   string `json:"name"`
	ID     string `json:"id"`
	Title  string `json:"title"`
	Body   string `json:"body"`
	// English is the same in English, if the program has it ("en").
	English *Words `json:"en,omitempty"`
}

// Words are the texts of a notice in another language.
type Words struct {
	Name  string `json:"name"`
	Title string `json:"title"`
	Body  string `json:"body"`
}

func fits(title, body string) bool {
	return strings.TrimSpace(title) != "" && utf8.RuneCountInString(title) <= noticeTitle && utf8.RuneCountInString(body) <= noticeBody
}

// Limits of web/src-tauri/src/plugin_notify.rs, and how many a plugin may
// show within noticeWindow; the rest are dropped.
const (
	noticeTitle  = 64
	noticeBody   = 256
	noticeLimit  = 10
	noticeWindow = time.Minute
	noticeLine   = 16 << 10
)

// notices reads the program's requests until its output ends. Anything else
// it prints is passed over.
func (p *proc) notices(out *bufio.Reader) {
	var shown []time.Time
	for {
		line, err := readLine(out, noticeLine)
		if err != nil {
			return
		}
		var r struct{ Notify *Notice }
		if !strings.HasPrefix(line, "{") || json.Unmarshal([]byte(line), &r) != nil || r.Notify == nil {
			continue
		}
		n := r.Notify
		n.Plugin, n.Name = p.v.Manifest.ID, p.v.Manifest.Name
		if n.ID == "" || len(n.ID) > 64 || !fits(n.Title, n.Body) {
			continue
		}
		if n.English != nil {
			if !fits(n.English.Title, n.English.Body) {
				continue
			}
			n.English.Name = p.v.Manifest.Title(true)
		}
		p.mu.Lock()
		allowed := p.notify
		p.mu.Unlock()
		if !allowed || !p.v.Manifest.Asks("notifications") || p.h.OnNotice == nil {
			continue
		}
		now := time.Now()
		for len(shown) > 0 && now.Sub(shown[0]) > noticeWindow {
			shown = shown[1:]
		}
		if len(shown) >= noticeLimit {
			continue
		}
		shown = append(shown, now)
		p.h.OnNotice(*n)
	}
}

// readLine returns the next line, or "" for one longer than limit.
func readLine(r *bufio.Reader, limit int) (string, error) {
	var line []byte
	long := false
	for {
		part, err := r.ReadSlice('\n')
		if long = long || len(line)+len(part) > limit; !long {
			line = append(line, part...)
		}
		switch {
		case errors.Is(err, bufio.ErrBufferFull):
			continue
		case err != nil && !(errors.Is(err, io.EOF) && len(line) > 0):
			return "", err
		case long:
			return "", nil
		}
		return strings.TrimSpace(string(line)), nil
	}
}
