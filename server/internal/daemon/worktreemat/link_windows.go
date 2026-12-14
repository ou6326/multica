//go:build windows

package worktreemat

import (
	"fmt"
	"os"
	"os/exec"

	"github.com/multica-ai/multica/server/pkg/consolewindow"
)

// createSharedLink creates a symlink when permitted, falling back to a
// directory junction (mklink /J) for directories when unprivileged symlink
// creation is unavailable on Windows.
func createSharedLink(src, dst string, isDir bool) error {
	if err := os.Symlink(src, dst); err == nil {
		return nil
	}
	if !isDir {
		return fmt.Errorf("create symlink %s -> %s: symlink privilege required for files on Windows", dst, src)
	}
	cmd := exec.Command("cmd", "/c", "mklink", "/J", dst, src)
	consolewindow.Hide(cmd)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("mklink /J %s %s: %s: %w", dst, src, out, err)
	}
	return nil
}

// isLinkMode detects both Windows symlinks and directory junctions (reported
// as ModeDir|ModeIrregular by Go's os.Lstat).
func isLinkMode(mode os.FileMode) bool {
	return mode&(os.ModeSymlink|os.ModeIrregular) != 0
}
