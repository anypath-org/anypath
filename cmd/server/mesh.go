package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

// meshControl manages the private network of each account in Headscale.
// Each account is a Headscale user; the access policy only lets nodes of the
// same user reach each other.
type meshControl interface {
	join(ctx context.Context, account, device string) (key string, err error)
	remove(ctx context.Context, account, device string) error
	removeAccount(ctx context.Context, account string) error
}

// meshSettings reads MESH_CONTROL_URL, MESH_API_URL and MESH_API_KEY(_FILE).
// All are empty when the private network is disabled.
func meshSettings() (meshControl, string, error) {
	public, api := os.Getenv("MESH_CONTROL_URL"), os.Getenv("MESH_API_URL")
	key := os.Getenv("MESH_API_KEY")
	if file := os.Getenv("MESH_API_KEY_FILE"); file != "" {
		b, err := os.ReadFile(file)
		if err != nil {
			return nil, "", err
		}
		key = strings.TrimSpace(string(b))
	}
	if public == "" && api == "" && key == "" {
		return nil, "", nil
	}
	if p, err := url.Parse(public); err != nil || p.Scheme != "https" || p.Host == "" {
		return nil, "", errors.New("MESH_CONTROL_URL must be an https URL")
	}
	if a, err := url.Parse(api); err != nil || (a.Scheme != "http" && a.Scheme != "https") || a.Host == "" || key == "" {
		return nil, "", errors.New("MESH_API_URL and MESH_API_KEY are required")
	}
	return &headscale{api: strings.TrimSuffix(api, "/") + "/api/v1", key: key, client: &http.Client{Timeout: 15 * time.Second}}, public, nil
}

type headscale struct {
	api, key string
	client   *http.Client
}

func meshUser(account string) string { return "a" + account + "@" }

func (h *headscale) call(ctx context.Context, method, path string, body, out any) error {
	var rd *bytes.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	} else {
		rd = bytes.NewReader(nil)
	}
	req, err := http.NewRequestWithContext(ctx, method, h.api+path, rd)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+h.key)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := h.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("headscale %s %s: %s", method, path, resp.Status)
	}
	if out != nil {
		return json.NewDecoder(resp.Body).Decode(out)
	}
	return nil
}

type hsUser struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

func (h *headscale) user(ctx context.Context, account string, create bool) (string, error) {
	var list struct{ Users []hsUser }
	if err := h.call(ctx, "GET", "/user?name="+url.QueryEscape(meshUser(account)), nil, &list); err != nil {
		return "", err
	}
	for _, u := range list.Users {
		if u.Name == meshUser(account) {
			return u.ID, nil
		}
	}
	if !create {
		return "", nil
	}
	var made struct{ User hsUser }
	if err := h.call(ctx, "POST", "/user", map[string]string{"name": meshUser(account)}, &made); err != nil {
		return "", err
	}
	return made.User.ID, nil
}

type hsNode struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	GivenName string `json:"givenName"`
}

func (h *headscale) nodes(ctx context.Context, account string) ([]hsNode, error) {
	var list struct{ Nodes []hsNode }
	err := h.call(ctx, "GET", "/node?user="+url.QueryEscape(meshUser(account)), nil, &list)
	return list.Nodes, err
}

func (h *headscale) join(ctx context.Context, account, device string) (string, error) {
	uid, err := h.user(ctx, account, true)
	if err != nil {
		return "", err
	}
	// A device joins again after losing its state: drop the old node first.
	if err := h.remove(ctx, account, device); err != nil {
		return "", err
	}
	var key struct {
		PreAuthKey struct{ Key string } `json:"preAuthKey"`
	}
	err = h.call(ctx, "POST", "/preauthkey", map[string]any{
		"user": uid, "reusable": false, "ephemeral": false,
		"expiration": time.Now().Add(10 * time.Minute).UTC().Format(time.RFC3339),
	}, &key)
	if err != nil {
		return "", err
	}
	if key.PreAuthKey.Key == "" {
		return "", errors.New("headscale returned no key")
	}
	return key.PreAuthKey.Key, nil
}

func (h *headscale) remove(ctx context.Context, account, device string) error {
	nodes, err := h.nodes(ctx, account)
	if err != nil {
		return err
	}
	for _, n := range nodes {
		if n.Name == device || n.GivenName == device {
			if err := h.call(ctx, "DELETE", "/node/"+url.PathEscape(n.ID), nil, nil); err != nil {
				return err
			}
		}
	}
	return nil
}

func (h *headscale) removeAccount(ctx context.Context, account string) error {
	uid, err := h.user(ctx, account, false)
	if err != nil || uid == "" {
		return err
	}
	nodes, err := h.nodes(ctx, account)
	if err != nil {
		return err
	}
	for _, n := range nodes {
		if err := h.call(ctx, "DELETE", "/node/"+url.PathEscape(n.ID), nil, nil); err != nil {
			return err
		}
	}
	return h.call(ctx, "DELETE", "/user/"+url.PathEscape(uid), nil, nil)
}
