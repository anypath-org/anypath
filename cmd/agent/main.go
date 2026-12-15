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
	fmt.Fprintln(os.Stderr, "用法：anypath-agent login | share list|add 名称 路径|remove 名称 | run | logout")
	os.Exit(2)
}
