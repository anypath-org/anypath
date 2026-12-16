package main

import (
	"anypath/internal/config"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"

	"gopkg.in/yaml.v3"
)

// Relays belong to the space (docs/decisions/0012-space-boundary.md). The
// server turns [[relays]] into a DERP map file that Headscale reads from
// derp.paths and hands to devices; Headscale adds its own relay.

// firstRegion leaves room below for the embedded relay (901 by default).
const firstRegion = 910

var hostPattern = regexp.MustCompile(`^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$`)

// Headscale reads derp.paths with yaml.v3 into tailcfg.DERPMap: field names
// are lower-cased and region keys must be plain integers, so JSON won't do.
type derpNode struct {
	Name     string `yaml:"name"`
	RegionID int    `yaml:"regionid"`
	HostName string `yaml:"hostname"`
	IPv4     string `yaml:"ipv4,omitempty"`
	IPv6     string `yaml:"ipv6,omitempty"`
	STUNPort int    `yaml:"stunport"`
	DERPPort int    `yaml:"derpport"`
}

type derpRegion struct {
	RegionID   int        `yaml:"regionid"`
	RegionCode string     `yaml:"regioncode"`
	RegionName string     `yaml:"regionname"`
	Nodes      []derpNode `yaml:"nodes"`
}

func derpMap(relays []map[string]any) ([]byte, error) {
	regions := map[int]derpRegion{}
	seen := map[string]bool{}
	for i, r := range relays {
		text := func(key string) (string, error) {
			switch v := r[key].(type) {
			case nil:
				return "", nil
			case string:
				return v, nil
			}
			return "", fmt.Errorf("relays[%d].%s 应为字符串", i, key)
		}
		number := func(key string, fallback int) (int, error) {
			switch v := r[key].(type) {
			case nil:
				return fallback, nil
			case int64:
				if v >= 0 && v <= 65535 {
					return int(v), nil
				}
			}
			return 0, fmt.Errorf("relays[%d].%s 应为端口号", i, key)
		}
		code, err := text("region")
		if err != nil {
			return nil, err
		}
		name, err := text("name")
		if err != nil {
			return nil, err
		}
		host, err := text("host")
		if err != nil {
			return nil, err
		}
		ipv4, err := text("ipv4")
		if err != nil {
			return nil, err
		}
		ipv6, err := text("ipv6")
		if err != nil {
			return nil, err
		}
		port, err := number("port", 443)
		if err != nil {
			return nil, err
		}
		stun, err := number("stun_port", 3478)
		if err != nil {
			return nil, err
		}
		switch {
		case code == "":
			return nil, fmt.Errorf("relays[%d] 缺少 region", i)
		case seen[code]:
			return nil, fmt.Errorf("中继 region %q 重复", code)
		case !hostPattern.MatchString(host):
			return nil, fmt.Errorf("relays[%d].host 应为域名", i)
		}
		seen[code] = true
		if name == "" {
			name = code
		}
		if stun == 0 {
			stun = -1 // tailcfg: -1 disables STUN, 0 would mean 3478
		}
		id := firstRegion + i
		regions[id] = derpRegion{id, code, name, []derpNode{{
			Name: strconv.Itoa(id) + "a", RegionID: id, HostName: host,
			IPv4: ipv4, IPv6: ipv6, STUNPort: stun, DERPPort: port,
		}}}
	}
	return yaml.Marshal(map[string]any{"regions": regions})
}

// reloadRelays rereads the configuration file, if any, and rewrites the DERP
// map. On error the previous map stays in place.
func reloadRelays(file string) error {
	if file != "" {
		if err := config.Load(file); err != nil {
			return err
		}
	}
	relays := config.Tables("relays")
	b, err := derpMap(relays)
	if err != nil {
		return err
	}
	out := config.Get("DERP_MAP_FILE", "")
	if out == "" {
		if len(relays) > 0 {
			return errors.New("配置了中继但未设置 DERP_MAP_FILE")
		}
		return nil
	}
	tmp, err := os.CreateTemp(filepath.Dir(out), ".derp-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(b); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Chmod(0644); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), out)
}
