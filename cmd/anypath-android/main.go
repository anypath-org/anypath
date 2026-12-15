// Command anypath-android is built with -buildmode=c-shared into
// libanypathnode.so for the Android client, which loads it at runtime and
// calls the exported functions in export.go (docs/decisions/0009). Every
// call takes and returns JSON; the Android client stops the node when the
// app goes to the background.
package main

import (
	"encoding/json"
	"sync"

	"anypath/internal/mesh"
)

func main() {}

var (
	mu      sync.Mutex
	session *mesh.Session
)

func reply(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func errorReply(err error) string { return reply(mesh.Report{Error: err.Error()}) }

// start replaces any running node. Input is mesh.Start, output the first report.
func start(config string) string {
	var cfg mesh.Start
	if err := json.Unmarshal([]byte(config), &cfg); err != nil {
		return reply(mesh.Report{Error: "invalid start config"})
	}
	mu.Lock()
	defer mu.Unlock()
	if session != nil {
		session.Close()
		session = nil
	}
	s, first, err := mesh.Open(cfg, nil)
	if err != nil {
		return errorReply(err)
	}
	session = s
	return reply(first)
}

// status returns the latest report, or null when no node runs.
func status() string {
	mu.Lock()
	defer mu.Unlock()
	if session == nil {
		return "null"
	}
	select {
	case <-session.Done():
		last := session.Last()
		if !last.Revoked {
			session = nil
			return "null"
		}
		return reply(last)
	default:
		return reply(session.Last())
	}
}

func setShares(list string) string {
	var shares []mesh.Share
	if err := json.Unmarshal([]byte(list), &shares); err != nil {
		return reply(mesh.Report{Error: "invalid shares"})
	}
	mu.Lock()
	defer mu.Unlock()
	if session == nil {
		return reply(mesh.Report{Error: "本机设备未运行"})
	}
	r, err := session.SetShares(shares)
	if err != nil {
		return errorReply(err)
	}
	return reply(r)
}

func stop() {
	mu.Lock()
	defer mu.Unlock()
	if session != nil {
		session.Close()
		session = nil
	}
}
