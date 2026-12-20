package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"time"
	"unicode/utf16"
)

// Synced plugin data (openspec/changes/pomodoro-plugin, docs/decisions/0013):
// one opaque string per account and plugin, written with the revision the
// writer last read. The server does not know which plugin a key names; the
// client derives it from the publisher key and the plugin ID.

var pluginKeyPattern = regexp.MustCompile(`^[0-9a-f]{32}\.[a-z0-9][a-z0-9.-]{0,127}$`)

const (
	pluginDataUnits = 65536 // UTF-16 code units, as the SDK counts them
	pluginDataBody  = 256 << 10
	pluginDataDocs  = 64
	pluginDataRate  = 120 // writes per account and minute
)

func (s *accounts) pluginRoutes(m *http.ServeMux) {
	m.HandleFunc("GET /api/plugin-data/{key}", s.authed(s.readPluginData))
	m.HandleFunc("PUT /api/plugin-data/{key}", s.authed(s.writePluginData))
	m.HandleFunc("DELETE /api/plugin-data/{key}", s.authed(s.clearPluginData))
}

func pluginKeyOf(w http.ResponseWriter, r *http.Request) (string, bool) {
	key := r.PathValue("key")
	if !pluginKeyPattern.MatchString(key) {
		http.Error(w, "插件标识格式错误", 400)
		return "", false
	}
	return key, true
}

type pluginDocument struct {
	Value    string `json:"value"`
	Revision int64  `json:"revision"`
	Time     int64  `json:"time"`
}

func (s *accounts) pluginDocument(q interface {
	QueryRow(string, ...any) *sql.Row
}, account, key string) (pluginDocument, error) {
	d := pluginDocument{Time: s.now().UnixMilli()}
	err := q.QueryRow("SELECT value, revision FROM plugin_data WHERE account=$1 AND plugin=$2", account, key).Scan(&d.Value, &d.Revision)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return d, err
}

func writeDocument(w http.ResponseWriter, status int, d pluginDocument) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(d)
}

func (s *accounts) readPluginData(w http.ResponseWriter, r *http.Request, u session) {
	key, ok := pluginKeyOf(w, r)
	if !ok {
		return
	}
	d, err := s.pluginDocument(s.db, u.account, key)
	if err != nil {
		http.Error(w, "读取失败", 500)
		return
	}
	writeDocument(w, 200, d)
}

func (s *accounts) writePluginData(w http.ResponseWriter, r *http.Request, u session) {
	key, ok := pluginKeyOf(w, r)
	if !ok {
		return
	}
	var body struct {
		Value    *string `json:"value"`
		Revision *int64  `json:"revision"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, pluginDataBody)).Decode(&body); err != nil || body.Value == nil || body.Revision == nil {
		http.Error(w, "请求格式错误", 400)
		return
	}
	if len(utf16.Encode([]rune(*body.Value))) > pluginDataUnits {
		http.Error(w, "同步数据超过 65536 个字符的上限", 413)
		return
	}
	if wait := s.limits.wait(s.now(), rule{"plugin-data:" + u.account, pluginDataRate, time.Minute}); wait > 0 {
		tooMany(w, wait)
		return
	}
	s.limits.hit(s.now(), "plugin-data:"+u.account)
	tx, err := s.db.Begin()
	if err != nil {
		http.Error(w, "写入失败", 500)
		return
	}
	defer tx.Rollback()
	current, err := s.pluginDocument(tx, u.account, key)
	if err != nil {
		http.Error(w, "写入失败", 500)
		return
	}
	if current.Revision != *body.Revision {
		writeDocument(w, 409, current)
		return
	}
	if current.Revision == 0 {
		var n int
		if err := tx.QueryRow("SELECT count(*) FROM plugin_data WHERE account=$1", u.account).Scan(&n); err != nil {
			http.Error(w, "写入失败", 500)
			return
		}
		if n >= pluginDataDocs {
			http.Error(w, "同步数据已达上限：每个账号最多 64 个插件", 507)
			return
		}
	}
	next := pluginDocument{Value: *body.Value, Revision: current.Revision + 1, Time: s.now().UnixMilli()}
	if _, err := tx.Exec("INSERT INTO plugin_data(account, plugin, value, revision, updated) VALUES($1, $2, $3, $4, $5) ON CONFLICT(account, plugin) DO UPDATE SET value=excluded.value, revision=excluded.revision, updated=excluded.updated", u.account, key, next.Value, next.Revision, next.Time); err != nil {
		http.Error(w, "写入失败", 500)
		return
	}
	if err := tx.Commit(); err != nil {
		http.Error(w, "写入失败", 500)
		return
	}
	s.tenant(u.account).hub.notify("plugin-data:" + key)
	// The value is the writer's own; only the new revision goes back.
	next.Value = ""
	writeDocument(w, 200, next)
}

func (s *accounts) clearPluginData(w http.ResponseWriter, r *http.Request, u session) {
	key, ok := pluginKeyOf(w, r)
	if !ok {
		return
	}
	if _, err := s.db.Exec("DELETE FROM plugin_data WHERE account=$1 AND plugin=$2", u.account, key); err != nil {
		http.Error(w, "清除失败", 500)
		return
	}
	s.tenant(u.account).hub.notify("plugin-data:" + key)
	w.WriteHeader(204)
}
