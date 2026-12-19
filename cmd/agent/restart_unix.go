//go:build unix

package main

import (
	"os"
	"syscall"
)

// restartInto runs the updated program in place of this process.
func restartInto(path string) error {
	return syscall.Exec(path, os.Args, os.Environ())
}
