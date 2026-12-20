package mesh

import (
	"context"
	"errors"
	"net/netip"
	"testing"
	"time"

	"tailscale.com/client/tailscale/apitype"
	"tailscale.com/ipn/ipnstate"
	"tailscale.com/tailcfg"
	"tailscale.com/types/key"
)

// fakePath answers status, pings and WhoIs like a tsnet local client. Like
// the real one, status lists endpoints only for this device; a peer's
// endpoints come from WhoIs.
type fakePath struct {
	self, peer []string
	cur        string
	missing    bool
	online     bool
	pings      []*ipnstate.PingResult // answered in turn; the last repeats
	pinged     int
}

const peerID = "0123456789abcdef0123456789abcdef"

func (f *fakePath) Status(context.Context) (*ipnstate.Status, error) {
	st := &ipnstate.Status{Self: &ipnstate.PeerStatus{Addrs: f.self}, Peer: map[key.NodePublic]*ipnstate.PeerStatus{}}
	if !f.missing {
		st.Peer[key.NewNode().Public()] = &ipnstate.PeerStatus{
			HostName: peerID, TailscaleIPs: []netip.Addr{netip.MustParseAddr("100.64.0.2")},
			CurAddr: f.cur, Relay: "sg", Online: f.online,
		}
	}
	return st, nil
}

func (f *fakePath) Ping(ctx context.Context, ip netip.Addr, kind tailcfg.PingType) (*ipnstate.PingResult, error) {
	if kind != tailcfg.PingDisco || ip != netip.MustParseAddr("100.64.0.2") {
		return nil, errors.New("unexpected ping")
	}
	f.pinged++
	if len(f.pings) == 0 {
		<-ctx.Done()
		return nil, ctx.Err()
	}
	r := f.pings[min(f.pinged, len(f.pings))-1]
	return r, nil
}

func (f *fakePath) WhoIs(ctx context.Context, addr string) (*apitype.WhoIsResponse, error) {
	if f.missing || addr != "100.64.0.2" {
		return nil, errors.New("no match")
	}
	n := &tailcfg.Node{}
	for _, s := range f.peer {
		n.Endpoints = append(n.Endpoints, netip.MustParseAddrPort(s))
	}
	return &apitype.WhoIsResponse{Node: n}, nil
}

var (
	viaRelay = &ipnstate.PingResult{DERPRegionID: 900, DERPRegionCode: "sg", LatencySeconds: 0.08}
	viaLAN   = &ipnstate.PingResult{Endpoint: "192.168.1.20:41641", LatencySeconds: 0.003}
)

func TestRouteProbesBeforeSayingRelay(t *testing.T) {
	ctx := context.Background()
	// Just joined: no trusted direct address yet, but the LAN answers.
	f := &fakePath{pings: []*ipnstate.PingResult{viaLAN}}
	var p paths
	if r := p.route(ctx, f, peerID); r != "direct" {
		t.Fatalf("route %q, want direct", r)
	}
	// Already direct: no probe.
	f = &fakePath{cur: "192.168.1.20:41641"}
	if r := p.route(ctx, f, peerID); r != "direct" || f.pinged != 0 {
		t.Fatalf("route %q pinged %d", r, f.pinged)
	}
	if r := p.route(ctx, nil, peerID); r != "server" {
		t.Fatalf("without a network: %q", r)
	}
	if r := p.route(ctx, &fakePath{missing: true}, peerID); r != "mesh" {
		t.Fatalf("unknown peer: %q", r)
	}
}

func TestRouteRelayProbesOncePerPeriod(t *testing.T) {
	ctx := context.Background()
	now := time.Unix(1000, 0)
	p := paths{now: func() time.Time { return now }}
	f := &fakePath{pings: []*ipnstate.PingResult{viaRelay}}
	for range 3 {
		if r := p.route(ctx, f, peerID); r != "relay" {
			t.Fatalf("route %q, want relay", r)
		}
	}
	if f.pinged != 1 {
		t.Fatalf("pinged %d times within the period", f.pinged)
	}
	now = now.Add(probeEvery + time.Second)
	p.route(ctx, f, peerID)
	if f.pinged != 2 {
		t.Fatalf("pinged %d times after the period", f.pinged)
	}
	// A peer that never answers costs at most probeWait.
	start := time.Now()
	if r := p.route(ctx, &fakePath{}, "fedcba9876543210fedcba9876543210"); r != "mesh" {
		t.Fatalf("route %q", r)
	}
	slow := &fakePath{}
	q := paths{}
	if r := q.route(ctx, slow, peerID); r != "relay" || time.Since(start) > probeWait+time.Second {
		t.Fatalf("route %q after %v", r, time.Since(start))
	}
}

func TestDiagnose(t *testing.T) {
	ctx := context.Background()
	// Direct after a relayed answer.
	f := &fakePath{online: true, self: []string{"192.168.1.10:41641", "203.0.113.5:41641"},
		peer: []string{"192.168.1.20:41641"}, pings: []*ipnstate.PingResult{viaRelay, viaLAN}}
	d := diagnose(ctx, f, "online", peerID)
	if d.Route != "direct" || d.Endpoint != "192.168.1.20:41641" || d.Latency != 3 || !d.Peer || !d.Online || !d.LAN || d.Relay != "sg" {
		t.Fatalf("%+v", d)
	}
	// Same exit address, only the relay answers.
	f = &fakePath{online: true, self: []string{"10.0.0.5:1", "203.0.113.5:2"},
		peer: []string{"172.16.0.9:3", "203.0.113.5:4"}, pings: []*ipnstate.PingResult{viaRelay}}
	d = diagnose(ctx, f, "online", peerID)
	if d.Route != "relay" || d.Endpoint != "" || !d.LAN || f.pinged != diagnosePings || d.Latency != 80 {
		t.Fatalf("%+v pinged %d", d, f.pinged)
	}
	// Different networks.
	f = &fakePath{online: true, self: []string{"192.168.1.10:1", "198.51.100.1:2"},
		peer: []string{"192.168.2.10:3", "203.0.113.5:4"}, pings: []*ipnstate.PingResult{viaRelay}}
	if d = diagnose(ctx, f, "online", peerID); d.LAN {
		t.Fatalf("%+v", d)
	}
	// The phone of the report: same exit and LAN, behind a proxy's TUN
	// adapter (198.18.0.1), which is no public address.
	f = &fakePath{online: true, self: []string{"223.72.120.184:61840", "192.168.31.2:61840"},
		peer:  []string{"223.72.120.184:57757", "10.50.196.212:57757", "192.168.31.170:57757", "198.18.0.1:57757", "[2409:8100:2a57:84b7:28df:afff:fe61:f697]:57757"},
		pings: []*ipnstate.PingResult{viaRelay}}
	if d = diagnose(ctx, f, "online", peerID); !d.LAN || !d.PeerTUN || d.SelfTUN {
		t.Fatalf("%+v", d)
	}
	if sameLAN([]string{"198.18.0.1:1"}, []string{"198.18.0.1:2"}) {
		t.Fatal("two TUN adapters are no shared network")
	}
	// Not in the network, or this device has none.
	if d = diagnose(ctx, &fakePath{missing: true}, "online", peerID); d.Peer || d.Route != "server" {
		t.Fatalf("%+v", d)
	}
	if d = diagnose(ctx, nil, "offline", peerID); d.Mesh != "offline" || d.Route != "server" {
		t.Fatalf("%+v", d)
	}
}
