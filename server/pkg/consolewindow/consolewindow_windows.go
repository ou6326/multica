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

// Hide keeps cmd from showing a console window. Call it before cmd.Start.
// Stdio pipes keep working: STARTF_USESTDHANDLES takes precedence over the
// console.
//
// Once AttachHidden has put this process on a pseudoconsole, the child simply
// inherits it: a pseudoconsole has no window and is never handed to Windows
// Terminal. The child gets a process group of its own, so console Ctrl+C
// stays off by default for it and its descendants. Otherwise the child gets a
// new console that starts hidden, as before.
func Hide(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.HideWindow = true
	if onPseudoConsole.Load() {
		cmd.SysProcAttr.CreationFlags &^= createNewConsole
		cmd.SysProcAttr.CreationFlags |= createNewProcessGroup
		return
	}
	cmd.SysProcAttr.CreationFlags |= createNewConsole
}
