package main

import (
	"anypath/internal/config"
	"context"
	"crypto/rand"
	"encoding/json"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type File struct {
	Path string
	Size int64
}
type Task struct {
	File
	Status string
	Done   int64
}
type Agent struct {
	sync.Mutex
	root *os.Root
	cloudProfile
	revision   uint64
	cancelScan context.CancelFunc
	cloud      map[string]File
	tasks      map[string]*Task
	queue      chan job
	refresh    chan struct{}
	warning    string
	changes    chan struct{}
	// onChange, when set, also hears every state change. It must not block.
	onChange func()
	started  sync.Once
	// life bounds rclone runs; nil means the process lifetime.
	life context.Context
}

func (a *Agent) ctx() context.Context {
	if a.life != nil {
		return a.life
	}
	return lifetime
}

func newAgent(dir string) (*Agent, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	return &Agent{changes: make(chan struct{}, 1), root: root, tasks: map[string]*Task{}, queue: make(chan job, 1000), refresh: make(chan struct{}, 1)}, nil
}

// start runs the download worker and the periodic cloud listing, once.
func (a *Agent) start() {
	a.started.Do(func() {
		go a.worker()
		go func() {
			tick := time.NewTicker(5 * time.Minute)
			defer tick.Stop()
			for {
				select {
				case <-tick.C:
				case <-a.refresh:
				}
				a.scan()
			}
		}()
	})
}

// mux serves the download interface: state, download, refresh and file.
func (a *Agent) mux(deviceName string) *http.ServeMux {
	m := http.NewServeMux()
	m.HandleFunc("GET /api/file", a.serve)
	m.HandleFunc("POST /api/refresh", func(w http.ResponseWriter, r *http.Request) {
		a.Lock()
		enabled := a.remote != ""
		a.Unlock()
		if !enabled {
			http.Error(w, "网盘服务已停用", 409)
			return
		}
		select {
		case a.refresh <- struct{}{}:
		default:
		}
	})
	m.HandleFunc("POST /api/download", func(w http.ResponseWriter, r *http.Request) {
		a.Lock()
		defer a.Unlock()
		f, ok := a.cloud[r.URL.Query().Get("path")]
		if !ok || !a.enqueue(f) {
			http.Error(w, "文件不存在、已下载或队列已满", 409)
		}
	})
	m.HandleFunc("GET /api/state", func(w http.ResponseWriter, r *http.Request) {
		local := []File{}
		err := fs.WalkDir(a.root.FS(), ".", func(p string, d fs.DirEntry, e error) error {
			if e != nil {
				return e
			}
			if !d.IsDir() && valid(p) {
				if s, e := d.Info(); e == nil && s.Mode().IsRegular() {
					local = append(local, File{p, s.Size()})
				}
			}
			return nil
		})
		if err != nil {
			http.Error(w, "无法读取下载目录", 500)
			return
		}
		a.Lock()
		defer a.Unlock()
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"cloud": a.cloud, "local": local, "tasks": a.tasks, "warning": a.warning, "auto": a.auto, "folder": a.folder, "cloudEnabled": a.remote != "", "deviceName": deviceName})
	})
	return m
}

func valid(p string) bool {
	return p != "." && fs.ValidPath(p) && filepath.IsLocal(p) && !strings.ContainsAny(p, "\\:\r\n\x00") && !strings.Contains(p, ".anypath-part")
}
func (a *Agent) download(f job, t *Task) error {
	if err := a.root.MkdirAll(path.Dir(f.Path), 0700); err != nil {
		return err
	}
	tmp := path.Join(path.Dir(f.Path), ".anypath-part-"+rand.Text())
	out, err := a.root.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer a.root.Remove(tmp)
	defer out.Close()
	ctx, cancel := context.WithCancel(a.ctx())
	defer cancel()
	cmd := exec.CommandContext(ctx, "rclone", "cat", "--retries", "1", "--", f.src)
	cmd.Stderr = os.Stderr
	cmd.Stdout = writer{out, a, t}
	if err = cmd.Run(); err != nil {
		return err
	}
	if err = out.Close(); err != nil {
		return err
	}
	if f.Size >= 0 && t.Done != f.Size {
		return io.ErrUnexpectedEOF
	}
	// Publish without overwriting an existing file.
	return a.root.Link(tmp, f.Path)
}

type writer struct {
	out *os.File
	a   *Agent
	t   *Task
}

func (w writer) Write(p []byte) (int, error) {
	n, e := w.out.Write(p)
	w.a.Lock()
	w.t.Done += int64(n)
	w.a.Unlock()
	w.a.changed()
	return n, e
}
func (a *Agent) worker() {
	for f := range a.queue {
		a.Lock()
		t := a.tasks[f.Path]
		t.Status = "下载中"
		a.Unlock()
		a.changed()
		err := a.download(f, t)
		a.Lock()
		if err != nil {
			log.Println(err)
			t.Status = "失败"
		} else {
			t.Status = "完成"
		}
		a.Unlock()
		a.changed()
	}
}
func (a *Agent) serve(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Query().Get("path")
	if !valid(p) {
		http.NotFound(w, r)
		return
	}
	f, e := a.root.Open(p)
	if e != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	s, e := f.Stat()
	if e != nil || !s.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	kind := map[string]string{".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp"}[strings.ToLower(path.Ext(p))]
	if kind == "" || r.URL.Query().Has("save") {
		kind = "application/octet-stream"
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": path.Base(p)}))
	}
	w.Header().Set("Content-Type", kind)
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	http.ServeContent(w, r, s.Name(), s.ModTime(), f)
}
func main() {
	if subcommand(os.Args[1:]) {
		return
	}
	a, err := newAgent(config.Get("DOWNLOAD_DIR", "downloads"))
	if err != nil {
		log.Fatal(err)
	}
	if raw, managed := os.LookupEnv("ANYPATH_CLOUD_PROFILE"); managed && os.Getenv("ANYPATH_SIDECAR") == "1" {
		p, err := parseProfile([]byte(raw))
		if err != nil {
			log.Fatal(err)
		}
		a.configure(p)
	} else {
		a.configure(cloudProfile{remote: config.Get("REMOTE", "pikpak:"), auto: strings.Trim(os.Getenv("AUTO_FOLDER"), "/")})
	}
	key := deviceKey(func(data []byte) {
		p, err := parseProfile(data)
		if err != nil {
			log.Print("invalid cloud configuration")
			return
		}
		a.configure(p)
	})
	if os.Getenv("ANYPATH_PAIR") != "1" {
		a.start()
	}
	m := a.mux(config.Get("DEVICE_NAME", "工作空间设备"))
	s := http.Server{Addr: config.Get("AGENT_LISTEN", "127.0.0.1:8091"), ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !config.Match(r.Header.Get("Authorization"), "Bearer "+key) {
			http.Error(w, "unauthorized", 401)
			return
		}
		m.ServeHTTP(w, r)
	})}
	if server := os.Getenv("SERVER_URL"); server != "" {
		m.HandleFunc("GET /internal/events", a.events)
		connect(server, key, s.Handler, a.start)
		return
	}
	log.Fatal(s.ListenAndServe())
}
