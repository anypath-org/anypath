package mesh

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// Share is a directory this device exposes read-only to the account's
// other devices. Nothing is shared by default.
type Share struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

var shareName = regexp.MustCompile(`^[^/\\\x00-\x1f]{1,64}$`)

// ValidShares checks names and that every path is an existing absolute
// directory.
func ValidShares(list []Share) error {
	seen := map[string]bool{}
	if len(list) > 32 {
		return errors.New("最多共享 32 个目录")
	}
	for _, s := range list {
		if !shareName.MatchString(s.Name) || s.Name == "." || s.Name == ".." || strings.TrimSpace(s.Name) != s.Name {
			return errors.New("共享名称无效")
		}
		if seen[s.Name] {
			return errors.New("共享名称重复")
		}
		seen[s.Name] = true
		if !filepath.IsAbs(s.Path) {
			return errors.New("请填写绝对路径")
		}
		info, err := os.Stat(s.Path)
		if err != nil || !info.IsDir() {
			return errors.New("目录不存在：" + s.Path)
		}
	}
	return nil
}

// Shares stores the share list in a JSON file. It is re-read when the file
// changes so other processes (the desktop shell, the CLI) can edit it.
type Shares struct {
	file string
	mu   sync.Mutex
	mod  time.Time
	list []Share
}

func NewShares(file string) *Shares { return &Shares{file: file} }

func (s *Shares) List() []Share {
	s.mu.Lock()
	defer s.mu.Unlock()
	info, err := os.Stat(s.file)
	if err != nil {
		s.list, s.mod = nil, time.Time{}
		return nil
	}
	if !info.ModTime().Equal(s.mod) {
		var list []Share
		b, err := os.ReadFile(s.file)
		if err == nil && json.Unmarshal(b, &list) == nil && ValidShares(list) == nil {
			s.list = list
		} else {
			s.list = nil
		}
		s.mod = info.ModTime()
	}
	return append([]Share(nil), s.list...)
}

func (s *Shares) Save(list []Share) error {
	if err := ValidShares(list); err != nil {
		return err
	}
	if list == nil {
		list = []Share{}
	}
	b, _ := json.MarshalIndent(list, "", "  ")
	if err := os.MkdirAll(filepath.Dir(s.file), 0700); err != nil {
		return err
	}
	tmp := s.file + ".tmp"
	if err := os.WriteFile(tmp, b, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, s.file)
}

type entry struct {
	Name     string `json:"name"`
	Dir      bool   `json:"dir,omitempty"`
	Size     int64  `json:"size,omitempty"`
	Modified string `json:"modified,omitempty"`
}

// Files serves the shares read-only:
//
//	GET /                 list of share names
//	GET /{share}/{path}   directory listing (JSON) or file contents with Range
func Files(shares func() []Share) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" && r.Method != "HEAD" {
			http.Error(w, "method not allowed", 405)
			return
		}
		raw := r.URL.Path
		for _, part := range strings.Split(raw, "/") {
			if part == ".." || part == "." {
				http.Error(w, "forbidden", 403)
				return
			}
		}
		clean := strings.TrimPrefix(path.Clean("/"+raw), "/")
		list := shares()
		if clean == "" {
			out := make([]entry, 0, len(list))
			for _, s := range list {
				out = append(out, entry{Name: s.Name, Dir: true})
			}
			writeJSON(w, out)
			return
		}
		name, rest, _ := strings.Cut(clean, "/")
		var share *Share
		for i := range list {
			if list[i].Name == name {
				share = &list[i]
			}
		}
		if share == nil {
			http.Error(w, "not found", 404)
			return
		}
		root, err := os.OpenRoot(share.Path)
		if err != nil {
			http.Error(w, "not found", 404)
			return
		}
		defer root.Close()
		if rest == "" {
			rest = "."
		}
		f, err := root.Open(rest)
		if err != nil {
			if strings.Contains(err.Error(), "escapes") {
				http.Error(w, "forbidden", 403)
			} else {
				http.Error(w, "not found", 404)
			}
			return
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil {
			http.Error(w, "not found", 404)
			return
		}
		if !info.IsDir() {
			if !info.Mode().IsRegular() {
				http.Error(w, "not found", 404)
				return
			}
			w.Header().Set("Cache-Control", "private, no-store")
			http.ServeContent(w, r, info.Name(), info.ModTime(), f)
			return
		}
		items, err := f.ReadDir(-1)
		if err != nil {
			http.Error(w, "not found", 404)
			return
		}
		out := make([]entry, 0, len(items))
		for _, it := range items {
			i, err := it.Info()
			if err != nil {
				continue
			}
			e := entry{Name: it.Name(), Dir: it.IsDir(), Modified: i.ModTime().UTC().Format(time.RFC3339)}
			if !e.Dir {
				if !i.Mode().IsRegular() {
					continue
				}
				e.Size = i.Size()
			}
			out = append(out, e)
		}
		sort.Slice(out, func(a, b int) bool {
			if out[a].Dir != out[b].Dir {
				return out[a].Dir
			}
			return strings.ToLower(out[a].Name) < strings.ToLower(out[b].Name)
		})
		writeJSON(w, out)
	})
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(v)
}
