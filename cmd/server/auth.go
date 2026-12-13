package main

import (
	"anypath/internal/config"
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type administrator struct {
	username, sessionKey string
	salt, digest         []byte
	slots                chan struct{}
}

func newAdmin(username, encoded, key string) (*administrator, error) {
	saltHex, digestHex, _ := strings.Cut(encoded, ":")
	salt, e1 := hex.DecodeString(saltHex)
	digest, e2 := hex.DecodeString(digestHex)
	if strings.TrimSpace(username) == "" || len(username) > 128 || e1 != nil || e2 != nil || len(salt) != 16 || len(digest) != 32 {
		return nil, errors.New("invalid ADMIN_USERNAME or ADMIN_PASSWORD_HASH")
	}
	mac := hmac.New(sha256.New, []byte(key))
	mac.Write([]byte("admin-session\x00" + username + "\x00" + encoded))
	return &administrator{username: username, sessionKey: string(mac.Sum(nil)), salt: salt, digest: digest, slots: make(chan struct{}, 2)}, nil
}

func (a *administrator) login(w http.ResponseWriter, r *http.Request) {
	var credentials struct{ Username, Password string }
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 8192))
	if err != nil || json.Unmarshal(body, &credentials) != nil || credentials.Password == "" {
		http.Error(w, "用户名或密码错误", 401)
		return
	}
	select {
	case a.slots <- struct{}{}:
		defer func() { <-a.slots }()
	default:
		http.Error(w, "请稍后再试", 429)
		return
	}
	digest, err := pbkdf2.Key(sha256.New, credentials.Password, a.salt, 600000, 32)
	if err != nil || !hmac.Equal(digest, a.digest) || !config.Match(credentials.Username, a.username) {
		http.Error(w, "用户名或密码错误", 401)
		return
	}
	expiry := time.Now().Add(7 * 24 * time.Hour)
	http.SetCookie(w, &http.Cookie{Name: sessionName(r), Value: sign(a.sessionKey, strconv.FormatInt(expiry.Unix(), 10)), Path: "/", Secure: config.Get("LOCAL_HTTP", "") != "1", HttpOnly: true, SameSite: http.SameSiteStrictMode, Expires: expiry})
}

// Cookies share a host across ports. Preserve the default name for standard
// installations and keep sessions of other instances from overwriting it.
func sessionName(r *http.Request) string {
	_, port, err := net.SplitHostPort(r.Host)
	if err == nil && port != "443" && port != "80" {
		if p, err := strconv.ParseUint(port, 10, 16); err == nil {
			return "session_" + strconv.FormatUint(p, 10)
		}
	}
	return "session"
}
