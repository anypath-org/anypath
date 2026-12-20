//go:build !windows

package mesh

// firewallState reports whether the firewall lets the private network in:
// "allowed", "missing", or "" where there is nothing to check.
var firewallState = func() string { return "" }
