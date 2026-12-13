package config

import (
	"crypto/subtle"
	"log"
	"os"
)

func Get(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
func Secret(key string) string {
	v := os.Getenv(key)
	if len(v) < 32 {
		log.Fatalf("%s requires at least 32 characters", key)
	}
	return v
}
func Match(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }
