// Package config reads server settings from the environment and an optional
// TOML file (docs/decisions/0012-space-boundary.md). Every top-level key of
// the file is the lower-case name of an environment variable; the
// environment wins when both set a key.
package config

import (
	"crypto/subtle"
	"fmt"
	"os"
	"strconv"
	"strings"
	"sync"

	"github.com/BurntSushi/toml"
)

var (
	mu     sync.RWMutex
	values = map[string]string{}
	tables = map[string][]map[string]any{}
)

// Load reads a TOML file. Top-level values must be strings, integers or
// booleans; arrays of tables (such as [[relays]]) are kept for Tables.
func Load(path string) error {
	var raw map[string]any
	if _, err := toml.DecodeFile(path, &raw); err != nil {
		return fmt.Errorf("read %s: %w", path, err)
	}
	next, lists := map[string]string{}, map[string][]map[string]any{}
	for k, v := range raw {
		switch v := v.(type) {
		case string:
			next[strings.ToUpper(k)] = v
		case int64:
			next[strings.ToUpper(k)] = strconv.FormatInt(v, 10)
		case bool:
			next[strings.ToUpper(k)] = strconv.FormatBool(v)
		case []map[string]any:
			lists[k] = v
		default:
			return fmt.Errorf("%s: unsupported value for %s", path, k)
		}
	}
	mu.Lock()
	values, tables = next, lists
	mu.Unlock()
	return nil
}

// Reset forgets the loaded file.
func Reset() {
	mu.Lock()
	values, tables = map[string]string{}, map[string][]map[string]any{}
	mu.Unlock()
}

// Get returns the environment variable, else the file value, else fallback.
func Get(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	mu.RLock()
	defer mu.RUnlock()
	if v, ok := values[key]; ok && v != "" {
		return v
	}
	return fallback
}

// Secret returns KEY, or the trimmed contents of the file named by KEY_FILE.
// A KEY environment variable wins over both.
func Secret(key string) (string, error) {
	if v := os.Getenv(key); v != "" {
		return v, nil
	}
	if file := Get(key+"_FILE", ""); file != "" {
		b, err := os.ReadFile(file)
		if err != nil {
			return "", err
		}
		return strings.TrimSpace(string(b)), nil
	}
	return Get(key, ""), nil
}

// Tables returns an array of tables from the file, such as [[relays]].
func Tables(name string) []map[string]any {
	mu.RLock()
	defer mu.RUnlock()
	return tables[name]
}

func Match(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }
