package plugins

import (
	"os/exec"
	"syscall"
)

// hideWindow keeps console programs from opening a window.
func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}
