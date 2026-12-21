//go:build unix && !linux

package main

import (
	"os"
	"os/exec"
	"syscall"
)

// The tunnel runs in its own process group, so Ctrl+C in the terminal reaches
// only slipstream, which then stops the tunnel in an orderly way.
func setProcAttrs(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
}

func interruptProcess(cmd *exec.Cmd) error { return cmd.Process.Signal(os.Interrupt) }

// bindToParent: macOS and BSD have no simple "die with parent" option. A
// clean exit (Ctrl+C, SIGTERM) still stops the tunnel.
func bindToParent(*exec.Cmd) {}
