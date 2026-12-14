//go:build windows

package consolewindow

import (
	"os/exec"
	"syscall"
)

// createNewConsole allocates a console for the child. With HideWindow
// (STARTF_USESHOWWINDOW + SW_HIDE) that console never shows, and anything the
// child starts in turn (git's hooks, ssh, sh) inherits it rather than getting
// a visible console of its own. CREATE_NO_WINDOW would strip the console
// instead, which brings those grandchild windows back.
const createNewConsole = 0x00000010

// Hide starts cmd with a hidden console. Call it before cmd.Start. Stdio pipes
// keep working: STARTF_USESTDHANDLES takes precedence over the new console.
func Hide(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.HideWindow = true
	cmd.SysProcAttr.CreationFlags |= createNewConsole
}
