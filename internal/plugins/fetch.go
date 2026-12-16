package plugins

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
)

// ProgramPath is where the program of a plugin version is stored. All
// spaces share it.
func ProgramPath(root string, m *Manifest) string {
	name := Target()
	if name == "windows-x64" {
		name += ".exe"
	}
	return filepath.Join(root, "programs", m.ID, m.Version, name)
}

func digestFile(path string) (int64, string, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, "", err
	}
	defer f.Close()
	h := sha256.New()
	n, err := io.Copy(h, f)
	return n, hex.EncodeToString(h.Sum(nil)), err
}

// Fetched reports whether the program of v for this platform is already
// in root with the declared size and checksum.
func Fetched(root string, v *Verified) bool {
	p, ok := v.Manifest.Program()
	if !ok {
		return false
	}
	n, sum, err := digestFile(ProgramPath(root, &v.Manifest))
	return err == nil && n == p.Size && sum == p.SHA256
}

// Fetch downloads the program for this device unless a verified copy is
// already stored, checks its size and SHA-256 against the signed manifest
// and stores it atomically. A program that does not match is never saved.
func Fetch(ctx context.Context, client *http.Client, root string, v *Verified) (string, error) {
	p, ok := v.Manifest.Program()
	if !ok {
		return "", errors.New("此插件不支持本机平台")
	}
	path := ProgramPath(root, &v.Manifest)
	if n, sum, err := digestFile(path); err == nil && n == p.Size && sum == p.SHA256 {
		return path, nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, "GET", p.URL, nil)
	if err != nil {
		return "", err
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("无法下载插件程序：%w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", fmt.Errorf("无法下载插件程序：HTTP %d", resp.StatusCode)
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".download-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(tmp.Name())
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(tmp, h), io.LimitReader(resp.Body, p.Size+1))
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return "", fmt.Errorf("无法下载插件程序：%w", err)
	}
	if n != p.Size || hex.EncodeToString(h.Sum(nil)) != p.SHA256 {
		return "", errors.New("插件程序校验失败，未安装")
	}
	if err := os.Chmod(tmp.Name(), 0755); err != nil {
		return "", err
	}
	if err := os.Rename(tmp.Name(), path); err != nil {
		return "", err
	}
	return path, nil
}
