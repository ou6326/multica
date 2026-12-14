package agent

import (
	"context"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

// fakeAgy writes an `agy` stand-in whose `models` subcommand runs body.
func fakeAgy(t *testing.T, body string) Command {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("shell-script fake binary requires a POSIX shell")
	}
	path := filepath.Join(t.TempDir(), "agy")
	writeTestExecutable(t, path, []byte("#!/bin/sh\nif [ \"$1\" = \"models\" ]; then\n"+body+"\nfi\n"))
	return Command{Path: path}
}

const fakeAgyCatalog = `printf 'gemini-4-neon-high\tGemini 4 Neon (High)\n'
printf 'gemini-4-neon-xhigh\tGemini 4 Neon (XHigh)\n'
printf 'gemini-4-neon-medium\tGemini 4 Neon (Medium)\n'
printf 'gemini-4-neon-low\tGemini 4 Neon (Low)\n'`

func TestDiscoverAntigravityModelsReturnsCompleteCatalog(t *testing.T) {
	t.Parallel()
	cmd := fakeAgy(t, fakeAgyCatalog+"\nprintf 'hydrogen\tHydrogen\\n'\nexit 0")

	models, err := discoverAntigravityModelsWithin(context.Background(), cmd, 5*time.Second)
	if err != nil {
		t.Fatalf("discover: %v", err)
	}
	if len(models) != 5 {
		t.Fatalf("got %d models, want 5: %+v", len(models), models)
	}
	if err := antigravityModelError("hydrogen", models); err != nil {
		t.Fatalf("a model in the complete catalog was rejected: %v", err)
	}
}

// A slow `agy models` that has printed only the first records when the cap
// hits must not yield that prefix as the catalog: it would be cached and used
// to reject every model past the cut.
func TestDiscoverAntigravityModelsDropsOutputCutByTimeout(t *testing.T) {
	t.Parallel()
	cmd := fakeAgy(t, fakeAgyCatalog+"\nsleep 5\nprintf 'hydrogen\tHydrogen\\n'")

	start := time.Now()
	models, err := discoverAntigravityModelsWithin(context.Background(), cmd, 300*time.Millisecond)
	if err != nil {
		t.Fatalf("discover: %v", err)
	}
	if len(models) != 0 {
		t.Fatalf("partial catalog from a timed-out run was kept: %+v", models)
	}
	if elapsed := time.Since(start); elapsed > 4*time.Second {
		t.Fatalf("discovery did not stop at its timeout (took %s)", elapsed)
	}
	// An empty catalog leaves the check to agy rather than rejecting.
	if err := antigravityModelError("hydrogen", models); err != nil {
		t.Fatalf("model rejected after a failed discovery: %v", err)
	}
}

func TestDiscoverAntigravityModelsDropsOutputOfFailedRun(t *testing.T) {
	t.Parallel()
	cmd := fakeAgy(t, fakeAgyCatalog+"\nexit 1")

	models, err := discoverAntigravityModelsWithin(context.Background(), cmd, 5*time.Second)
	if err != nil {
		t.Fatalf("discover: %v", err)
	}
	if len(models) != 0 {
		t.Fatalf("output of a non-zero exit was kept: %+v", models)
	}
}

// The failed discovery must not reach the cache, so the next task retries.
func TestAntigravityFailedDiscoveryIsNotCached(t *testing.T) {
	const key = "test-antigravity-failed-discovery"
	reset := func() {
		modelCacheMu.Lock()
		delete(modelCache, key)
		modelCacheMu.Unlock()
	}
	reset()
	t.Cleanup(reset)

	cmd := fakeAgy(t, fakeAgyCatalog+"\nexit 1")
	calls := 0
	for i := 0; i < 2; i++ {
		catalog, err := cachedDiscovery(key, func() (Catalog, error) {
			calls++
			return discovered(discoverAntigravityModelsWithin(context.Background(), cmd, 5*time.Second))
		})
		if err != nil {
			t.Fatalf("cachedDiscovery: %v", err)
		}
		if catalog.Verified() {
			t.Fatalf("failed discovery produced a verified catalog: %+v", catalog)
		}
	}
	if calls != 2 {
		t.Fatalf("failed discovery was cached: fn called %d times, want 2", calls)
	}
}
