//go:build !unix

package main

import "errors"

func restartInto(string) error { return errors.New("此平台不支持原地重启") }
