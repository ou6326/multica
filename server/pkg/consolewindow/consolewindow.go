// Package consolewindow keeps helper processes from flashing a console window
// on Windows.
//
// The daemon runs detached from any console (see cmd_daemon_windows.go). When
// a detached process starts a console-subsystem program such as git.exe or
// cmd.exe, Windows gives that child a brand-new console, and its window shows
// on screen until the child exits: a black terminal that flashes up while a
// task is being prepared. Hide gives the child a console of its own that
// starts hidden, the same way the agent package hides runtime processes.
package consolewindow
