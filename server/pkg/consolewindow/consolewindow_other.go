//go:build !windows

package consolewindow

import "os/exec"

// Hide is a no-op outside Windows, where starting a child never opens a window.
func Hide(*exec.Cmd) {}

// AttachHidden is a no-op outside Windows.
func AttachHidden() (bool, error) { return false, nil }
