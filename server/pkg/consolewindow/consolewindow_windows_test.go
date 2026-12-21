//go:build windows

package consolewindow

import (
	"os/exec"
	"syscall"
	"testing"
)

func TestHideKeepsExistingFlags(t *testing.T) {
	cmd := exec.Command("git", "--version")
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x00000004}
	Hide(cmd)
	if !cmd.SysProcAttr.HideWindow {
		t.Fatal("HideWindow not set")
	}
	if cmd.SysProcAttr.CreationFlags != 0x00000004|createNewConsole {
		t.Fatalf("CreationFlags = %#x", cmd.SysProcAttr.CreationFlags)
	}
}

func TestHideRunsAHiddenChild(t *testing.T) {
	cmd := exec.Command("cmd", "/c", "echo", "ok")
	Hide(cmd)
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if string(out) == "" {
		t.Fatal("stdout pipe lost with a hidden console")
	}
}
