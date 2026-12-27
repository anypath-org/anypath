package main

import (
	"anypath/internal/config"
	"anypath/internal/language"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"
)

// The server runs one space in account mode. The official space is an
// ordinary deployment with its own settings (docs/decisions/0012).
func main() {
	if path := os.Getenv("ANYPATH_CONFIG"); path != "" {
		if err := config.Load(path); err != nil {
			log.Fatal(language.Say(err.Error()))
		}
	}
	if len(os.Args) > 1 {
		os.Exit(command(os.Args[1:], os.Stdin, os.Stdout, os.Stderr))
	}
	cfg, err := serverSettings()
	if err != nil {
		log.Fatal(language.Say(err.Error()))
	}
	if err := reloadRelays(""); err != nil {
		log.Fatal(language.Say(err.Error()))
	}
	svc, err := newAccounts(cfg)
	if err != nil {
		log.Fatal(language.Say(err.Error()))
	}
	// SIGHUP rereads the relays; other settings need a restart.
	hup := make(chan os.Signal, 1)
	signal.Notify(hup, syscall.SIGHUP)
	go func() {
		for range hup {
			if err := reloadRelays(os.Getenv("ANYPATH_CONFIG")); err != nil {
				log.Printf("relays not reloaded: %v", err)
			} else {
				log.Print("relays reloaded")
			}
		}
	}()
	s := http.Server{Addr: config.Get("LISTEN", "127.0.0.1:8080"), Handler: http.NewCrossOriginProtection().Handler(svc), ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(s.ListenAndServe())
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
