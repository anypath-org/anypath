// Command anypath-agent runs a device of an AnyPath account. See device.go.
package main

import (
	"fmt"
	"os"
)

func main() {
	if subcommand(os.Args[1:]) {
		return
	}
	fmt.Fprintln(os.Stderr, usage)
	os.Exit(2)
}
