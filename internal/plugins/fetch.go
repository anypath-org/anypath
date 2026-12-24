package plugins

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"hash"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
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

// Errors of Fetch that another attempt cannot fix.
var (
	ErrProgram     = errors.New("插件程序校验失败，未安装")
	ErrUnsupported = errors.New("此插件不支持本机平台")
)

// fetchStalls is how many times in a row a download may break off without
// new data before Fetch gives up.
const fetchStalls = 3

// Fetch downloads the program for this device unless a verified copy is
// already stored, checks its size and SHA-256 against the signed manifest
// and stores it atomically. A program that does not match is never saved.
// A connection that breaks off is resumed where it stopped.
func Fetch(ctx context.Context, client *http.Client, root string, v *Verified) (string, error) {
	return fetch(ctx, client, root, v, func(int64) {})
}

// fetch is Fetch that tells how many bytes of the program have arrived.
func fetch(ctx context.Context, client *http.Client, root string, v *Verified, arrived func(int64)) (string, error) {
	p, ok := v.Manifest.Program()
	if !ok {
		return "", ErrUnsupported
	}
	path := ProgramPath(root, &v.Manifest)
	if n, sum, err := digestFile(path); err == nil && n == p.Size && sum == p.SHA256 {
		return path, nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return "", err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".download-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	h := sha256.New()
	var n int64
	for stalls := 0; ; {
		got, err := fetchFrom(ctx, client, p.URL, n, p.Size, tmp, h, arrived)
		if got < 0 {
			// The server sent the whole program instead of the rest.
			n, got = 0, -got-1
		}
		n += got
		if err == nil {
			break
		}
		var broken *brokenError
		if !errors.As(err, &broken) || ctx.Err() != nil {
			return "", fmt.Errorf("无法下载插件程序：%w", err)
		}
		if got > 0 {
			stalls = 0
		} else if stalls++; stalls >= fetchStalls {
			return "", fmt.Errorf("无法下载插件程序：%w", broken.error)
		}
	}
	if err := tmp.Close(); err != nil {
		return "", fmt.Errorf("无法下载插件程序：%w", err)
	}
	if n != p.Size || hex.EncodeToString(h.Sum(nil)) != p.SHA256 {
		return "", ErrProgram
	}
	if err := os.Chmod(tmp.Name(), 0755); err != nil {
		return "", err
	}
	if err := os.Rename(tmp.Name(), path); err != nil {
		return "", err
	}
	return path, nil
}

type counter struct {
	n    int64
	tell func(int64)
}

func (c *counter) Write(b []byte) (int, error) {
	c.n += int64(len(b))
	c.tell(c.n)
	return len(b), nil
}

// brokenError is a response body that ended early; the rest can be
// requested again.
type brokenError struct{ error }

// fetchFrom appends the program from byte offset from to tmp and h and
// returns the bytes written. When the server ignores the range it starts
// over and returns -(bytes written)-1.
func fetchFrom(ctx context.Context, client *http.Client, url string, from, size int64, tmp *os.File, h hash.Hash, arrived func(int64)) (int64, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return 0, err
	}
	if from > 0 {
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-", from))
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	restart := false
	switch {
	case from > 0 && resp.StatusCode == 206 && strings.HasPrefix(resp.Header.Get("Content-Range"), fmt.Sprintf("bytes %d-", from)):
	case resp.StatusCode == 200:
		if from > 0 {
			if err := tmp.Truncate(0); err != nil {
				return 0, err
			}
			if _, err := tmp.Seek(0, io.SeekStart); err != nil {
				return 0, err
			}
			h.Reset()
			from, restart = 0, true
		}
	default:
		return 0, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	n, err := io.Copy(io.MultiWriter(tmp, h, &counter{from, arrived}), io.LimitReader(resp.Body, size+1-from))
	if err != nil {
		err = &brokenError{err}
	}
	if restart {
		return -n - 1, err
	}
	return n, err
}
