//go:build android

package main

/*
#include <stdlib.h>
*/
import "C"

import (
	"unsafe"

	_ "tailscale.com/feature/androidbin" // DNS without resolv.conf, last-resort interfaces
)

//export AnyPathNodeStart
func AnyPathNodeStart(config *C.char) *C.char { return C.CString(start(C.GoString(config))) }

//export AnyPathNodeStatus
func AnyPathNodeStatus() *C.char { return C.CString(status()) }

//export AnyPathNodeShares
func AnyPathNodeShares(shares *C.char) *C.char { return C.CString(setShares(C.GoString(shares))) }

//export AnyPathNodeStop
func AnyPathNodeStop() { stop() }

//export AnyPathFree
func AnyPathFree(p *C.char) { C.free(unsafe.Pointer(p)) }
