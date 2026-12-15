package main

import (
	"anypath/internal/config"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	_ "modernc.org/sqlite"
	"net"
	"net/http"
	"os"
	"strings"
)

// Each host has a separate administrator and session key.
type workspace struct {
	Host, Username, PasswordHash, AdminKey string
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
			if p.Host == "" {
				return nil, errors.New("workspace file requires Host")
			}
		}
		return spaces, nil
	}
	return []workspace{{Username: os.Getenv("ADMIN_USERNAME"), PasswordHash: os.Getenv("ADMIN_PASSWORD_HASH"), AdminKey: config.Secret("ADMIN_KEY")}}, nil
}

type spaces struct {
	hosts map[string]http.Handler
	stop  context.CancelFunc
}

func (p *spaces) Close() { p.stop() }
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
	for i, p := range profiles {
		name := strings.ToLower(p.Host)
		if router.hosts[name] != nil || name == "" && len(profiles) > 1 {
			return nil, errors.New("duplicate or missing host")
		}
		if len(p.AdminKey) < 32 || secrets[p.AdminKey] {
			return nil, errors.New("distinct ADMIN_KEY of 32+ bytes required")
		}
		secrets[p.AdminKey] = true
		h, e := newWorkspace(ctx, p)
		if e != nil {
			return nil, fmt.Errorf("workspace %d initialization failed: %w", i, e)
		}
		router.hosts[name] = h
	}
	return router, nil
}
