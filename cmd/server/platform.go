package main

import (
	"anypath/internal/config"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	_ "modernc.org/sqlite"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

// Each host has a separate database, session key and device channel.
type workspace struct {
	Host, SQLite, DatabaseURL, Username, PasswordHash, AdminKey, WriteKey, AgentKey, AgentURL string
}

func loadWorkspaces() ([]workspace, error) {
	if file := os.Getenv("WORKSPACES_FILE"); file != "" {
		data, err := os.ReadFile(file)
		if err != nil {
			return nil, err
		}
		var spaces []workspace
		if json.Unmarshal(data, &spaces) != nil || len(spaces) == 0 {
			return nil, errors.New("invalid workspace file")
		}
		for _, p := range spaces {
			if p.Host == "" || p.SQLite == "" {
				return nil, errors.New("workspace file requires Host and SQLite")
			}
		}
		return spaces, nil
	}
	return []workspace{{SQLite: os.Getenv("SQLITE_PATH"), DatabaseURL: os.Getenv("DATABASE_URL"), Username: os.Getenv("ADMIN_USERNAME"), PasswordHash: os.Getenv("ADMIN_PASSWORD_HASH"), AdminKey: config.Secret("ADMIN_KEY"), WriteKey: config.Secret("WRITE_KEY"), AgentKey: config.Secret("AGENT_KEY"), AgentURL: os.Getenv("AGENT_URL")}}, nil
}

type spaces struct {
	hosts     map[string]http.Handler
	databases []*sql.DB
	stop      context.CancelFunc
}

func (p *spaces) Close() {
	p.stop()
	for _, db := range p.databases {
		_ = db.Close()
	}
}
func (p *spaces) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if single := p.hosts[""]; single != nil {
		single.ServeHTTP(w, r)
		return
	}
	name := r.Host
	if host, _, err := net.SplitHostPort(name); err == nil {
		name = host
	}
	if h := p.hosts[strings.ToLower(name)]; h != nil {
		h.ServeHTTP(w, r)
		return
	}
	http.NotFound(w, r)
}
func platform(profiles []workspace) (result *spaces, err error) {
	ctx, stop := context.WithCancel(context.Background())
	router := &spaces{hosts: map[string]http.Handler{}, stop: stop}
	defer func() {
		if result == nil {
			router.Close()
		}
	}()
	secrets := map[string]bool{}
	var files []os.FileInfo
	for i, p := range profiles {
		name := strings.ToLower(p.Host)
		if router.hosts[name] != nil || name == "" && len(profiles) > 1 {
			return nil, errors.New("duplicate or missing host")
		}
		if (p.SQLite == "") == (p.DatabaseURL == "") {
			return nil, errors.New("choose either SQLITE_PATH or DATABASE_URL")
		}
		for _, k := range []string{p.AdminKey, p.AgentKey, p.WriteKey} {
			if len(k) < 32 || secrets[k] {
				return nil, errors.New("distinct keys of 32+ bytes required")
			}
			secrets[k] = true
		}
		if p.SQLite != "" {
			path, e := filepath.Abs(p.SQLite)
			if e != nil {
				return nil, e
			}
			p.SQLite = path
		}
		db, read, e := p.storage()
		if e != nil {
			return nil, fmt.Errorf("workspace %d storage: %w", i, e)
		}
		router.databases = append(router.databases, db)
		if p.SQLite != "" {
			info, e := os.Stat(p.SQLite)
			if e != nil {
				return nil, e
			}
			for _, prev := range files {
				if os.SameFile(prev, info) {
					return nil, errors.New("duplicate database")
				}
			}
			files = append(files, info)
		}
		h, e := newWorkspace(ctx, p, db, read)
		if e != nil {
			return nil, fmt.Errorf("workspace %d initialization failed: %w", i, e)
		}
		router.hosts[name] = h
	}
	return router, nil
}

func (p workspace) storage() (*sql.DB, string, error) {
	driver, dsn := "postgres", p.DatabaseURL
	schema := "CREATE TABLE IF NOT EXISTS records(id bigserial primary key, dataset text not null, data jsonb not null, created timestamptz default now())"
	read := "SELECT coalesce(json_agg(t ORDER BY id DESC),'[]') FROM (SELECT * FROM records ORDER BY id DESC LIMIT 100)t"
	if p.SQLite != "" {
		f, err := os.OpenFile(p.SQLite, os.O_CREATE|os.O_RDWR, 0600)
		if err != nil {
			return nil, "", err
		}
		f.Close()
		driver = "sqlite"
		path := filepath.ToSlash(p.SQLite)
		if !strings.HasPrefix(path, "/") {
			path = "/" + path
		}
		dsn = (&url.URL{Scheme: "file", Path: path}).String()
		schema = "CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY, dataset TEXT NOT NULL,data TEXT NOT NULL,created TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))"
		read = "SELECT json_group_array(json_object('id',id,'dataset',dataset,'data',json(data),'created',created)) FROM (SELECT * FROM records ORDER BY id DESC LIMIT 100)"
	}
	db, err := sql.Open(driver, dsn)
	if err != nil {
		return nil, "", err
	}
	if driver == "sqlite" {
		db.SetMaxOpenConns(1)
	}
	if _, err = db.Exec(schema); err != nil {
		db.Close()
		return nil, "", err
	}
	return db, read, nil
}
