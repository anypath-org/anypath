package mesh

import (
	"context"
	"errors"
	"net/http"
	"path/filepath"
	"runtime"
	"sync"
	"time"
)

// Start is what a client shell (desktop child process or Android library)
// passes to start the device of an official account.
type Start struct {
	Server     string      `json:"server"`
	Dir        string      `json:"dir"`
	Proxy      string      `json:"proxy"`
	Credential *Credential `json:"credential"`
	// Downloads is where the download service keeps files; the shell that
	// mounts the service reads it.
	Downloads string `json:"downloads,omitempty"`
	// Set by the program, not the shell: extra device services.
	Services map[string]http.Handler `json:"-"`
	Offered  func() []string         `json:"-"`
}

// Report is the state a client shell shows: exactly one of Status, Error
// or Revoked is meaningful.
type Report struct {
	Status  *Status `json:"status,omitempty"`
	Shares  []Share `json:"shares,omitempty"`
	OS      string  `json:"os,omitempty"`
	Error   string  `json:"error,omitempty"`
	Revoked bool    `json:"revoked,omitempty"`
}

// Session runs one node for a client shell and reports its state changes.
type Session struct {
	node   *Node
	emit   func(Report)
	cancel context.CancelFunc
	done   chan struct{}
	mu     sync.Mutex
	last   Report
}

// Open saves a new credential when given, starts the node and returns the
// first report. emit receives later reports (status changes, revocation)
// from another goroutine.
func Open(start Start, emit func(Report)) (*Session, Report, error) {
	if !filepath.IsAbs(start.Dir) {
		return nil, Report{}, errors.New("invalid device directory")
	}
	if start.Credential != nil {
		start.Credential.Server = start.Server
		if err := SaveCredential(start.Dir, *start.Credential); err != nil {
			return nil, Report{}, err
		}
	}
	n, err := New(Config{Server: start.Server, Dir: start.Dir, Proxy: start.Proxy, Services: start.Services, Offered: start.Offered})
	if err != nil {
		return nil, Report{}, err
	}
	if emit == nil {
		emit = func(Report) {}
	}
	ctx, cancel := context.WithCancel(context.Background())
	s := &Session{node: n, emit: emit, cancel: cancel, done: make(chan struct{})}
	first := s.report()
	s.last = first
	go s.run(ctx)
	return s, first, nil
}

func (s *Session) report() Report {
	st := s.node.Status()
	return Report{Status: &st, Shares: s.node.Shares().List(), OS: runtime.GOOS}
}

func (s *Session) send(r Report) {
	s.mu.Lock()
	s.last = r
	s.mu.Unlock()
	s.emit(r)
}

func (s *Session) run(ctx context.Context) {
	defer close(s.done)
	done := make(chan error, 1)
	go func() { done <- s.node.Run(ctx) }()
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	last := s.node.Status().Mesh
	for {
		select {
		case err := <-done:
			if errors.Is(err, ErrRevoked) {
				s.send(Report{Revoked: true})
			}
			return
		case <-tick.C:
			if m := s.node.Status().Mesh; m != last {
				last = m
				s.send(s.report())
			}
		}
	}
}

// Emit forwards to Node.Emit.
func (s *Session) Emit(line string) { s.node.Emit(line) }

// Last returns the latest report.
func (s *Session) Last() Report {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.last
}

// Done is closed when the node stopped (Close or revocation).
func (s *Session) Done() <-chan struct{} { return s.done }

// SetShares replaces the shared directories and returns the new report.
func (s *Session) SetShares(shares []Share) (Report, error) {
	if err := s.node.Shares().Save(shares); err != nil {
		return Report{}, err
	}
	r := s.report()
	s.mu.Lock()
	if !s.last.Revoked {
		s.last = r
	}
	s.mu.Unlock()
	return r, nil
}

// Close stops the node and waits for it to leave the network.
func (s *Session) Close() {
	s.cancel()
	<-s.done
}
