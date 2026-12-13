package main

import (
	"anypath/internal/config"
	"bufio"
	"context"
	"errors"
	"io"
	"log"
	"os"
	"strings"
	"time"
)

var lifetime = context.Background()

// A private inherited pipe carries the device credential and signals parent exit.
func sidecar(in io.Reader, closed func(), change func([]byte)) (string, error) {
	b := bufio.NewReaderSize(in, 1025)
	line, err := b.ReadSlice('\n')
	if err != nil || len(line) < 33 || len(line) > 1025 || strings.IndexFunc(string(line[:len(line)-1]), func(r rune) bool { return r < '!' || r > '~' }) >= 0 {
		return "", errors.New("invalid device key")
	}
	key := string(line[:len(line)-1])
	go func() {
		defer closed()
		scanner := bufio.NewScanner(b)
		for scanner.Scan() {
			change(scanner.Bytes())
		}
	}()
	return key, nil
}
func deviceKey(change func([]byte)) string {
	if os.Getenv("ANYPATH_SIDECAR") != "1" {
		key := config.Secret("AGENT_KEY")
		os.Unsetenv("AGENT_KEY")
		return key
	}
	if os.Getenv("SERVER_URL") == "" {
		log.Fatal("sidecar needs a workspace")
	}
	ctx, cancel := context.WithCancel(context.Background())
	lifetime = ctx
	key, err := sidecar(os.Stdin, func() { cancel(); time.Sleep(250 * time.Millisecond); os.Exit(0) }, change)
	if err != nil {
		log.Fatal(err)
	}
	return key
}
