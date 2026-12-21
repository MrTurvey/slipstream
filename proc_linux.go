//go:build linux

package main

import (
	"os"
	"os/exec"
	"syscall"
)

// The tunnel runs in its own process group, so Ctrl+C in the terminal reaches
// only slipstream, which then stops the tunnel in an orderly way. Pdeathsig
// makes sure it doesn't outlive slipstream if slipstream is killed.
func setProcAttrs(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGTERM}
}

func interruptProcess(cmd *exec.Cmd) error { return cmd.Process.Signal(os.Interrupt) }

func bindToParent(*exec.Cmd) {} // handled by Pdeathsig
