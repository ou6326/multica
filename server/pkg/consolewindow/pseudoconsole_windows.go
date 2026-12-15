//go:build windows

package consolewindow

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

// Why a pseudoconsole
//
// Hide used to give every child a console of its own, created hidden
// (CREATE_NEW_CONSOLE + SW_HIDE). That stays invisible only while the old
// console host owns new consoles. When Windows Terminal is the default
// terminal application ("Let Windows decide" on recent Windows 11 builds),
// each new console is handed off to Windows Terminal instead, and Windows
// Terminal can draw the window before it honours the hide request. The result
// is the black window that flashes up while an agent starts.
//
// A pseudoconsole (ConPTY) is a console with no window at all and it is never
// handed off to a terminal. AttachHidden attaches the daemon to one, after
// which Hide stops creating consoles: children inherit the daemon's
// pseudoconsole, so there is nothing for Windows Terminal to show, and their
// own children (git, sh, cmd) still find a console to inherit, which is what
// #1521 needs.

const (
	createNewProcessGroup            = 0x00000200
	extendedStartupInfoPresent       = 0x00080000
	procThreadAttributePseudoConsole = 0x00020016
	ctrlCEvent                       = 0
	ctrlBreakEvent                   = 1
	attachConsoleRetries             = 100
	attachConsoleRetryDelay          = 20 * time.Millisecond
	holderPingCount                  = "600"
)

var (
	kernel32                              = syscall.NewLazyDLL("kernel32.dll")
	procCreatePseudoConsole               = kernel32.NewProc("CreatePseudoConsole")
	procInitializeProcThreadAttributeList = kernel32.NewProc("InitializeProcThreadAttributeList")
	procUpdateProcThreadAttribute         = kernel32.NewProc("UpdateProcThreadAttribute")
	procDeleteProcThreadAttributeList     = kernel32.NewProc("DeleteProcThreadAttributeList")
	procAttachConsole                     = kernel32.NewProc("AttachConsole")
	procGetConsoleWindow                  = kernel32.NewProc("GetConsoleWindow")
	procSetConsoleCtrlHandler             = kernel32.NewProc("SetConsoleCtrlHandler")
	procSetStdHandle                      = kernel32.NewProc("SetStdHandle")
)

// onPseudoConsole is set once this process sits on the pseudoconsole made by
// AttachHidden. Hide reads it to decide between inheriting and creating.
var onPseudoConsole atomic.Bool

var attachOnce sync.Once

// pseudoConsole keeps the handles alive for the life of the process. The
// output pipe is drained forever: if nobody reads it, a child that writes to
// its console blocks once the pipe fills.
type pseudoConsole struct {
	hpc    uintptr
	input  syscall.Handle
	output syscall.Handle
}

var daemonConsole *pseudoConsole

// AttachHidden puts this process on a hidden pseudoconsole, so that children
// started through Hide inherit it instead of getting a console of their own.
// It does nothing, and returns false, when the process already has a console
// (a daemon run in the foreground from a terminal shares the user's console,
// which must stay as it is) or when Windows has no pseudoconsole support
// (before Windows 10 1809). Callers then keep their previous behaviour.
//
// Call it at startup, before any child is started. It is safe to call more
// than once; only the first call does anything.
func AttachHidden() (bool, error) {
	var attached bool
	var err error
	attachOnce.Do(func() {
		attached, err = attachHidden()
		if attached {
			onPseudoConsole.Store(true)
		}
	})
	return onPseudoConsole.Load(), err
}

func attachHidden() (bool, error) {
	if procCreatePseudoConsole.Find() != nil {
		return false, nil
	}
	if hwnd, _, _ := procGetConsoleWindow.Call(); hwnd != 0 {
		return false, nil
	}

	pc, err := newPseudoConsole()
	if err != nil {
		return false, err
	}

	// AttachConsole needs a process that is already on the pseudoconsole.
	// A short-lived holder provides one; it is ended as soon as this process
	// has attached, because the console lives on for as long as the
	// pseudoconsole handle and its other clients do.
	holder, err := startHolder(pc.hpc)
	if err != nil {
		pc.close()
		return false, err
	}
	defer func() {
		_ = syscall.TerminateProcess(holder, 0)
		_ = syscall.CloseHandle(holder)
	}()
	holderPID, err := getProcessID(holder)
	if err != nil {
		pc.close()
		return false, err
	}

	saved := saveStdHandles()
	if err := attachWithRetry(holderPID); err != nil {
		pc.close()
		return false, err
	}
	// AttachConsole can repoint standard handles at the console. The daemon's
	// stdout and stderr go to its log files, so put them back.
	saved.restore()

	// Children inherit this console, so a console control event that any of
	// them raises for the whole console (GenerateConsoleCtrlEvent with group
	// 0) would also reach the daemon and shut it down. The daemon is stopped
	// over HTTP when it runs detached, so it can ignore Ctrl+C and Ctrl+Break
	// coming through this console.
	ignoreConsoleInterrupts()

	daemonConsole = pc
	return true, nil
}

func newPseudoConsole() (*pseudoConsole, error) {
	var inRead, inWrite, outRead, outWrite syscall.Handle
	if err := syscall.CreatePipe(&inRead, &inWrite, nil, 0); err != nil {
		return nil, fmt.Errorf("create pseudoconsole input pipe: %w", err)
	}
	if err := syscall.CreatePipe(&outRead, &outWrite, nil, 0); err != nil {
		_ = syscall.CloseHandle(inRead)
		_ = syscall.CloseHandle(inWrite)
		return nil, fmt.Errorf("create pseudoconsole output pipe: %w", err)
	}

	// COORD{X: 120, Y: 30}, passed by value as one 32-bit word.
	size := uintptr(uint32(120) | uint32(30)<<16)
	var hpc uintptr
	hr, _, _ := procCreatePseudoConsole.Call(size, uintptr(inRead), uintptr(outWrite), 0, uintptr(unsafe.Pointer(&hpc)))
	// The pseudoconsole keeps its own copies of these two ends.
	_ = syscall.CloseHandle(inRead)
	_ = syscall.CloseHandle(outWrite)
	if int32(hr) < 0 {
		_ = syscall.CloseHandle(inWrite)
		_ = syscall.CloseHandle(outRead)
		return nil, fmt.Errorf("CreatePseudoConsole: HRESULT %#x", uint32(hr))
	}

	pc := &pseudoConsole{hpc: hpc, input: inWrite, output: outRead}
	go drain(outRead)
	return pc, nil
}

// close is only used when setup fails part way. A working pseudoconsole is
// kept for the life of the process.
func (pc *pseudoConsole) close() {
	if pc == nil {
		return
	}
	if procClose := kernel32.NewProc("ClosePseudoConsole"); procClose.Find() == nil {
		procClose.Call(pc.hpc)
	}
	_ = syscall.CloseHandle(pc.input)
}

func drain(h syscall.Handle) {
	buf := make([]byte, 4096)
	for {
		var n uint32
		if err := syscall.ReadFile(h, buf, &n, nil); err != nil || n == 0 {
			_ = syscall.CloseHandle(h)
			return
		}
	}
}

// startupInfoEx mirrors STARTUPINFOEXW.
type startupInfoEx struct {
	syscall.StartupInfo
	attributeList uintptr
}

func startHolder(hpc uintptr) (syscall.Handle, error) {
	var listSize uintptr
	procInitializeProcThreadAttributeList.Call(0, 1, 0, uintptr(unsafe.Pointer(&listSize)))
	if listSize == 0 {
		return 0, fmt.Errorf("size proc thread attribute list: %w", syscall.GetLastError())
	}
	list := make([]byte, listSize)
	listPtr := uintptr(unsafe.Pointer(&list[0]))
	if r, _, e := procInitializeProcThreadAttributeList.Call(listPtr, 1, 0, uintptr(unsafe.Pointer(&listSize))); r == 0 {
		return 0, fmt.Errorf("initialize proc thread attribute list: %w", e)
	}
	defer procDeleteProcThreadAttributeList.Call(listPtr)
	if r, _, e := procUpdateProcThreadAttribute.Call(listPtr, 0, procThreadAttributePseudoConsole, hpc, unsafe.Sizeof(hpc), 0, 0); r == 0 {
		return 0, fmt.Errorf("set pseudoconsole attribute: %w", e)
	}

	si := startupInfoEx{attributeList: listPtr}
	si.Cb = uint32(unsafe.Sizeof(si))

	// ping waits without reading stdin, so the holder stays on the console
	// however its standard input is set up. It is terminated right after the
	// attach, and ends by itself if that somehow fails.
	systemRoot := os.Getenv("SystemRoot")
	if systemRoot == "" {
		systemRoot = `C:\Windows`
	}
	ping := filepath.Join(systemRoot, "System32", "PING.EXE")
	cmdline, err := syscall.UTF16PtrFromString(syscall.EscapeArg(ping) + " -n " + holderPingCount + " 127.0.0.1")
	if err != nil {
		return 0, err
	}
	var pi syscall.ProcessInformation
	err = syscall.CreateProcess(nil, cmdline, nil, nil, false, extendedStartupInfoPresent, nil, nil, &si.StartupInfo, &pi)
	runtime.KeepAlive(list)
	runtime.KeepAlive(&si)
	if err != nil {
		return 0, fmt.Errorf("start pseudoconsole holder: %w", err)
	}
	_ = syscall.CloseHandle(pi.Thread)
	return pi.Process, nil
}

func getProcessID(h syscall.Handle) (uint32, error) {
	proc := kernel32.NewProc("GetProcessId")
	pid, _, e := proc.Call(uintptr(h))
	if pid == 0 {
		return 0, fmt.Errorf("GetProcessId: %w", e)
	}
	return uint32(pid), nil
}

// attachWithRetry waits for the holder to finish connecting to the
// pseudoconsole; AttachConsole fails until it has.
func attachWithRetry(pid uint32) error {
	var lastErr error
	for i := 0; i < attachConsoleRetries; i++ {
		r, _, e := procAttachConsole.Call(uintptr(pid))
		if r != 0 {
			return nil
		}
		lastErr = e
		time.Sleep(attachConsoleRetryDelay)
	}
	return fmt.Errorf("attach to pseudoconsole: %w", lastErr)
}

var stdHandleIDs = [3]int{syscall.STD_INPUT_HANDLE, syscall.STD_OUTPUT_HANDLE, syscall.STD_ERROR_HANDLE}

type stdHandles [3]syscall.Handle

func saveStdHandles() stdHandles {
	var s stdHandles
	for i, id := range stdHandleIDs {
		h, _ := syscall.GetStdHandle(id)
		s[i] = h
	}
	return s
}

func (s stdHandles) restore() {
	for i, id := range stdHandleIDs {
		// STD_*_HANDLE are negative DWORDs.
		procSetStdHandle.Call(uintptr(uint32(int32(id))), uintptr(s[i]))
	}
}

var consoleInterruptHandler = syscall.NewCallback(func(ctrlType uint32) uintptr {
	if ctrlType == ctrlCEvent || ctrlType == ctrlBreakEvent {
		return 1 // handled: stop here, so Go's handler never turns it into a shutdown
	}
	return 0
})

// ignoreConsoleInterrupts registers a handler that swallows Ctrl+C and
// Ctrl+Break. Handlers run newest first, so this one sees the event before
// the Go runtime's own handler does.
func ignoreConsoleInterrupts() {
	procSetConsoleCtrlHandler.Call(consoleInterruptHandler, 1)
}

// setOnPseudoConsoleForTest makes Hide behave as if AttachHidden had (or had
// not) succeeded. Tests only.
func setOnPseudoConsoleForTest(v bool) (restore func()) {
	prev := onPseudoConsole.Load()
	onPseudoConsole.Store(v)
	return func() { onPseudoConsole.Store(prev) }
}
