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

func TestHideInheritsThePseudoConsole(t *testing.T) {
	restore := setOnPseudoConsoleForTest(true)
	defer restore()

	cmd := exec.Command("git", "--version")
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x00000004 | createNewConsole}
	Hide(cmd)
	if !cmd.SysProcAttr.HideWindow {
		t.Fatal("HideWindow not set")
	}
	if cmd.SysProcAttr.CreationFlags&createNewConsole != 0 {
		t.Fatalf("CreationFlags = %#x: a child must inherit the pseudoconsole, not get a console handed to the default terminal", cmd.SysProcAttr.CreationFlags)
	}
	if cmd.SysProcAttr.CreationFlags != 0x00000004|createNewProcessGroup {
		t.Fatalf("CreationFlags = %#x", cmd.SysProcAttr.CreationFlags)
	}
}
