//go:build android

package main

/*
#include <ifaddrs.h>
#include <net/if.h>
#include <netinet/in.h>
#include <sys/socket.h>
*/
import "C"

import (
	"errors"
	"net"
	"unsafe"

	"tailscale.com/net/netmon"
)

// Android denies apps the netlink link dump that net.Interfaces uses;
// bionic's getifaddrs still works and is what Java's NetworkInterface uses.
func init() {
	netmon.RegisterInterfaceGetter(interfaces)
}

func interfaces() ([]netmon.Interface, error) {
	var head *C.struct_ifaddrs
	if C.getifaddrs(&head) != 0 {
		return nil, errors.New("getifaddrs failed")
	}
	defer C.freeifaddrs(head)
	byName := map[string]*netmon.Interface{}
	var order []string
	for p := head; p != nil; p = p.ifa_next {
		name := C.GoString(p.ifa_name)
		ifc := byName[name]
		if ifc == nil {
			flags := uint(p.ifa_flags)
			var f net.Flags
			if flags&C.IFF_UP != 0 {
				f |= net.FlagUp
			}
			if flags&C.IFF_RUNNING != 0 {
				f |= net.FlagRunning
			}
			if flags&C.IFF_BROADCAST != 0 {
				f |= net.FlagBroadcast
			}
			if flags&C.IFF_LOOPBACK != 0 {
				f |= net.FlagLoopback
			}
			if flags&C.IFF_POINTOPOINT != 0 {
				f |= net.FlagPointToPoint
			}
			if flags&C.IFF_MULTICAST != 0 {
				f |= net.FlagMulticast
			}
			ifc = &netmon.Interface{
				Interface: &net.Interface{Index: int(C.if_nametoindex(p.ifa_name)), MTU: 1500, Name: name, Flags: f},
				AltAddrs:  []net.Addr{},
			}
			byName[name] = ifc
			order = append(order, name)
		}
		if ip, mask := sockaddr(p.ifa_addr), sockaddr(p.ifa_netmask); ip != nil && len(mask) == len(ip) {
			ifc.AltAddrs = append(ifc.AltAddrs, &net.IPNet{IP: ip, Mask: net.IPMask(mask)})
		}
	}
	out := make([]netmon.Interface, 0, len(order))
	for _, name := range order {
		out = append(out, *byName[name])
	}
	return out, nil
}

func sockaddr(sa *C.struct_sockaddr) net.IP {
	if sa == nil {
		return nil
	}
	switch sa.sa_family {
	case C.AF_INET:
		in := (*C.struct_sockaddr_in)(unsafe.Pointer(sa))
		b := (*[4]byte)(unsafe.Pointer(&in.sin_addr))
		return net.IP(append([]byte(nil), b[:]...))
	case C.AF_INET6:
		in := (*C.struct_sockaddr_in6)(unsafe.Pointer(sa))
		b := (*[16]byte)(unsafe.Pointer(&in.sin6_addr))
		return net.IP(append([]byte(nil), b[:]...))
	}
	return nil
}
