//go:build windows

package main

import (
	"os/exec"
	"sync"
	"syscall"
	"unsafe"
)

var (
	kernel32                     = syscall.NewLazyDLL("kernel32.dll")
	procGenerateConsoleCtrlEvent = kernel32.NewProc("GenerateConsoleCtrlEvent")
	procCreateJobObject          = kernel32.NewProc("CreateJobObjectW")
	procSetInformationJobObject  = kernel32.NewProc("SetInformationJobObject")
	procAssignProcessToJobObject = kernel32.NewProc("AssignProcessToJobObject")
)

// The tunnel runs in its own process group, so Ctrl+C in the terminal reaches
// only slipstream, which then stops the tunnel in an orderly way.
func setProcAttrs(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: syscall.CREATE_NEW_PROCESS_GROUP}
}

// interruptProcess sends Ctrl+Break to the child's process group, which Go
// programs such as cloudflared and tailscale treat like Ctrl+C.
func interruptProcess(cmd *exec.Cmd) error {
	const ctrlBreakEvent = 1
	r, _, err := procGenerateConsoleCtrlEvent.Call(ctrlBreakEvent, uintptr(cmd.Process.Pid))
	if r == 0 {
		return err
	}
	return nil
}

// A job object with "kill on close" makes Windows end the tunnel if
// slipstream itself dies without cleaning up (e.g. killed in Task Manager).
var (
	jobOnce   sync.Once
	jobHandle uintptr
)

type jobBasicLimit struct {
	PerProcessUserTimeLimit int64
	PerJobUserTimeLimit     int64
	LimitFlags              uint32
	MinimumWorkingSetSize   uintptr
	MaximumWorkingSetSize   uintptr
	ActiveProcessLimit      uint32
	Affinity                uintptr
	PriorityClass           uint32
	SchedulingClass         uint32
}

type jobExtendedLimit struct {
	Basic                 jobBasicLimit
	IoInfo                [6]uint64
	ProcessMemoryLimit    uintptr
	JobMemoryLimit        uintptr
	PeakProcessMemoryUsed uintptr
	PeakJobMemoryUsed     uintptr
}

func bindToParent(cmd *exec.Cmd) {
	jobOnce.Do(func() {
		h, _, _ := procCreateJobObject.Call(0, 0)
		if h == 0 {
			return
		}
		const (
			jobObjectExtendedLimitInformation = 9
			jobObjectLimitKillOnJobClose      = 0x2000
		)
		info := jobExtendedLimit{Basic: jobBasicLimit{LimitFlags: jobObjectLimitKillOnJobClose}}
		r, _, _ := procSetInformationJobObject.Call(h, jobObjectExtendedLimitInformation,
			uintptr(unsafe.Pointer(&info)), unsafe.Sizeof(info))
		if r == 0 {
			syscall.CloseHandle(syscall.Handle(h))
			return
		}
		jobHandle = h // deliberately never closed: it closes when slipstream exits
	})
	if jobHandle == 0 || cmd.Process == nil {
		return
	}
	const processSetQuota, processTerminate = 0x0100, 0x0001
	ph, err := syscall.OpenProcess(processSetQuota|processTerminate, false, uint32(cmd.Process.Pid))
	if err != nil {
		return
	}
	defer syscall.CloseHandle(ph)
	procAssignProcessToJobObject.Call(jobHandle, uintptr(ph))
}
