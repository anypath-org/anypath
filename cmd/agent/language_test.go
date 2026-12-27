package main

import (
	"os"
	"testing"
)

// The tests read the Chinese texts, whatever the language of the computer.
func TestMain(m *testing.M) {
	os.Setenv("LC_ALL", "zh_CN.UTF-8")
	os.Exit(m.Run())
}
