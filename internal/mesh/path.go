package mesh

import (
	"context"
	"net/netip"
	"sync"
	"time"

	"tailscale.com/client/tailscale/apitype"
	"tailscale.com/ipn/ipnstate"
	"tailscale.com/tailcfg"
)

// pathClient is the part of the tsnet local client that path checks use.
type pathClient interface {
	Status(ctx context.Context) (*ipnstate.Status, error)
	Ping(ctx context.Context, ip netip.Addr, kind tailcfg.PingType) (*ipnstate.PingResult, error)
	WhoIs(ctx context.Context, addr string) (*apitype.WhoIsResponse, error)
}

const (
	// probeEvery bounds how often a peer without a direct path is probed
	// while serving requests, so relayed requests rarely wait for it.
	probeEvery = 30 * time.Second
	// probeWait is how long a request waits for that probe. A peer on the
	// same network answers in milliseconds.
	probeWait = time.Second
	// diagnosePings and diagnoseWait bound a connection check.
	diagnosePings = 5
	diagnoseWait  = 2 * time.Second
)

// paths remembers when each peer was last probed.
type paths struct {
	mu     sync.Mutex
	probed map[string]time.Time
	now    func() time.Time
}

func (p *paths) due(id string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := time.Now()
	if p.now != nil {
		now = p.now()
	}
	if last, ok := p.probed[id]; ok && now.Sub(last) < probeEvery {
		return false
	}
	if p.probed == nil {
		p.probed = map[string]time.Time{}
	}
	p.probed[id] = now
	return true
}

func findPeer(st *ipnstate.Status, id string) *ipnstate.PeerStatus {
	for _, peer := range st.Peer {
		if peer.HostName == id {
			return peer
		}
	}
	return nil
}

// route describes how peer id is reached now: direct, relay, mesh (in the
// network, path unknown) or server. A new session starts on the relay while
// direct paths are tried, so without a trusted direct address the peer is
// probed first; the probe also tries every direct path.
func (p *paths) route(ctx context.Context, c pathClient, id string) string {
	if c == nil {
		return "server"
	}
	st, err := c.Status(ctx)
	if err != nil {
		return "mesh"
	}
	peer := findPeer(st, id)
	if peer == nil {
		return "mesh"
	}
	if peer.CurAddr != "" {
		return "direct"
	}
	if len(peer.TailscaleIPs) > 0 && p.due(id) {
		pctx, cancel := context.WithTimeout(ctx, probeWait)
		r, err := c.Ping(pctx, peer.TailscaleIPs[0], tailcfg.PingDisco)
		cancel()
		if err == nil && r.Err == "" && r.Endpoint != "" {
			return "direct"
		}
	}
	return "relay"
}

// Diagnosis is how this device reaches another one, for GET /net/{id}.
type Diagnosis struct {
	// Mesh is this device's private network state.
	Mesh string `json:"mesh"`
	// Peer: the device is a member of the network; Online: it is connected
	// to the network's control server.
	Peer   bool `json:"peer"`
	Online bool `json:"online"`
	// Route is direct, relay or server.
	Route    string `json:"route"`
	Endpoint string `json:"endpoint,omitempty"`
	// Latency of the last answer in milliseconds.
	Latency float64 `json:"latency,omitempty"`
	// Relay is the relay region the peer uses.
	Relay string `json:"relay,omitempty"`
	// LAN: both devices may be on the same local network.
	LAN bool `json:"lan"`
	// SelfTUN, PeerTUN: the device announces an address of a proxy's
	// virtual adapter, which may take over traffic between devices.
	SelfTUN bool `json:"selfTun,omitempty"`
	PeerTUN bool `json:"peerTun,omitempty"`
}

// diagnose probes peer id until it answers directly or diagnosePings
// probes were sent.
func diagnose(ctx context.Context, c pathClient, mesh, id string) Diagnosis {
	d := Diagnosis{Mesh: mesh, Route: "server"}
	if c == nil {
		return d
	}
	st, err := c.Status(ctx)
	if err != nil {
		return d
	}
	peer := findPeer(st, id)
	if peer == nil || len(peer.TailscaleIPs) == 0 {
		return d
	}
	d.Peer, d.Online, d.Relay = true, peer.Online, peer.Relay
	// Status lists endpoints only for this device; a peer's come from the
	// network map, which WhoIs returns.
	theirs := peer.Addrs
	if who, err := c.WhoIs(ctx, peer.TailscaleIPs[0].String()); err == nil && who.Node != nil {
		theirs = nil
		for _, ep := range who.Node.Endpoints {
			theirs = append(theirs, ep.String())
		}
	}
	var ours []string
	if st.Self != nil {
		ours = st.Self.Addrs
	}
	d.LAN = sameLAN(ours, theirs)
	d.SelfTUN, d.PeerTUN = hasTUN(ours), hasTUN(theirs)
	for range diagnosePings {
		if ctx.Err() != nil {
			break
		}
		pctx, cancel := context.WithTimeout(ctx, diagnoseWait)
		r, err := c.Ping(pctx, peer.TailscaleIPs[0], tailcfg.PingDisco)
		cancel()
		if err != nil || r.Err != "" {
			continue
		}
		d.Route = "relay"
		d.Latency = float64(int(r.LatencySeconds*10000+0.5)) / 10
		if r.DERPRegionCode != "" {
			d.Relay = r.DERPRegionCode
		}
		if r.Endpoint != "" {
			d.Route, d.Endpoint = "direct", r.Endpoint
			return d
		}
	}
	return d
}

// sameLAN guesses from the endpoints two devices announce whether they
// share a local network: the same public IPv4 address, or private IPv4
// addresses in the same /24.
func sameLAN(a, b []string) bool {
	parse := func(list []string) (public, private []netip.Addr) {
		for _, s := range list {
			ap, err := netip.ParseAddrPort(s)
			if err != nil {
				continue
			}
			ip := ap.Addr().Unmap()
			switch {
			case !ip.Is4() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || cgnat.Contains(ip) || tunNet.Contains(ip):
			case ip.IsPrivate():
				private = append(private, ip)
			default:
				public = append(public, ip)
			}
		}
		return
	}
	pa, la := parse(a)
	pb, lb := parse(b)
	for _, x := range pa {
		for _, y := range pb {
			if x == y {
				return true
			}
		}
	}
	for _, x := range la {
		for _, y := range lb {
			if x != y && x.As4()[0] == y.As4()[0] && x.As4()[1] == y.As4()[1] && x.As4()[2] == y.As4()[2] {
				return true
			}
		}
	}
	return false
}

var (
	cgnat = netip.MustParsePrefix("100.64.0.0/10")
	// tunNet is where Clash, Surge and similar proxies put their virtual
	// adapter (fake-IP mode). It is neither a LAN nor a public address.
	tunNet = netip.MustParsePrefix("198.18.0.0/15")
)

func hasTUN(list []string) bool {
	for _, s := range list {
		if ap, err := netip.ParseAddrPort(s); err == nil && tunNet.Contains(ap.Addr().Unmap()) {
			return true
		}
	}
	return false
}
