//go:build windows

package mesh

import (
	"errors"
	"os/exec"
	"sync"
	"syscall"
	"time"
)

// FirewallRule is the inbound rule the Windows installer adds for the
// device program (web/src-tauri/windows/hooks.nsh).
const FirewallRule = "AnyPath-Device-Network"

var firewall struct {
	sync.Mutex
	state string
	at    time.Time
}

// firewallState reports whether the firewall lets the private network in:
// "allowed" when the installer's rule exists, "missing" when it does not,
// "" when that cannot be told. Reading rules needs no administrator.
var firewallState = func() string {
	firewall.Lock()
	defer firewall.Unlock()
	if !firewall.at.IsZero() && time.Since(firewall.at) < time.Minute {
		return firewall.state
	}
	cmd := exec.Command("netsh", "advfirewall", "firewall", "show", "rule", "name="+FirewallRule)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
	err := cmd.Run()
	var exit *exec.ExitError
	switch {
	case err == nil:
		firewall.state = "allowed"
	case errors.As(err, &exit):
		firewall.state = "missing"
	default:
		firewall.state = ""
	}
	firewall.at = time.Now()
	return firewall.state
}
