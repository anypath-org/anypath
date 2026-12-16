package main

import (
	"anypath/internal/config"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
	"tailscale.com/tailcfg"
)

func TestDERPMap(t *testing.T) {
	b, err := derpMap([]map[string]any{
		{"region": "cn", "name": "内地", "host": "relay.example.cn"},
		{"region": "hk", "host": "relay.example.hk", "port": int64(8443), "stun_port": int64(0), "ipv4": "203.0.113.7"},
	})
	if err != nil {
		t.Fatal(err)
	}
	// Read it the way Headscale 0.29 does (hscontrol/derp/derp.go).
	var m tailcfg.DERPMap
	if err := yaml.Unmarshal(b, &m); err != nil {
		t.Fatalf("%v\n%s", err, b)
	}
	cn, hk := m.Regions[910], m.Regions[911]
	if len(m.Regions) != 2 || cn == nil || hk == nil || cn.RegionCode != "cn" || cn.RegionName != "内地" || hk.RegionName != "hk" {
		t.Fatalf("%s", b)
	}
	if n := cn.Nodes[0]; n.HostName != "relay.example.cn" || n.RegionID != 910 || n.DERPPort != 443 || n.STUNPort != 3478 || n.Name != "910a" {
		t.Fatalf("%+v", n)
	}
	if n := hk.Nodes[0]; n.DERPPort != 8443 || n.STUNPort != -1 || n.IPv4 != "203.0.113.7" {
		t.Fatalf("%+v", n)
	}
	// No relays: an empty map, so Headscale keeps only the embedded relay.
	if b, err := derpMap(nil); err != nil || strings.TrimSpace(string(b)) != `regions: {}` {
		t.Fatal(string(b), err)
	}
	for _, bad := range [][]map[string]any{
		{{"host": "relay.example.cn"}},
		{{"region": "cn"}},
		{{"region": "cn", "host": "a.example"}, {"region": "cn", "host": "b.example"}},
		{{"region": "cn", "host": "a.example", "port": "443"}},
		{{"region": "cn", "host": "https://a.example"}},
	} {
		if _, err := derpMap(bad); err == nil {
			t.Fatalf("accepted %v", bad)
		}
	}
}

func TestWriteDERPMap(t *testing.T) {
	t.Cleanup(config.Reset)
	file := filepath.Join(t.TempDir(), "derp.json")
	t.Setenv("DERP_MAP_FILE", file)
	cfg := filepath.Join(t.TempDir(), "anypath.toml")
	os.WriteFile(cfg, []byte("[[relays]]\nregion = \"cn\"\nhost = \"relay.example.cn\"\n"), 0600)
	if err := reloadRelays(cfg); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(file); !strings.Contains(string(b), "relay.example.cn") {
		t.Fatalf("%s", b)
	}
	// Reloading picks up a new relay; a broken file keeps the last map.
	os.WriteFile(cfg, []byte("[[relays]]\nregion = \"cn\"\nhost = \"relay.example.cn\"\n[[relays]]\nregion = \"hk\"\nhost = \"relay.example.hk\"\n"), 0600)
	if err := reloadRelays(cfg); err != nil {
		t.Fatal(err)
	}
	os.WriteFile(cfg, []byte("[[relays]]\nhost = 1\n"), 0600)
	if reloadRelays(cfg) == nil {
		t.Fatal("accepted broken relays")
	}
	if b, _ := os.ReadFile(file); !strings.Contains(string(b), "relay.example.hk") {
		t.Fatalf("%s", b)
	}
}
