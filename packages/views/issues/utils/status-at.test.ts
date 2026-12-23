// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { TimelineEntry } from "@multica/core/types";
import { statusAtFactory } from "./status-at";

const change = (id: string, at: string, from: string, to: string): TimelineEntry => ({
  type: "activity", id, actor_type: "agent", actor_id: "a", action: "status_changed",
  details: { from, to }, created_at: at,
});

describe("statusAtFactory", () => {
  const timeline = [
    change("c2", "2026-12-02T00:00:00Z", "in_progress", "in_review"),
    change("c1", "2026-12-01T00:00:00Z", "todo", "in_progress"),
  ];
  const statusAt = statusAtFactory(timeline, "in_review");

  it("reads the status after the last change by then", () => {
    expect(statusAt(Date.parse("2026-12-01T12:00:00Z"))).toBe("in_progress");
    expect(statusAt(Date.parse("2026-12-03T00:00:00Z"))).toBe("in_review");
    expect(statusAt(Date.parse("2026-12-01T00:00:00Z"))).toBe("in_progress");
  });

  it("uses the first change's source before any change", () => {
    expect(statusAt(Date.parse("2026-11-30T00:00:00Z"))).toBe("todo");
  });

  it("falls back to the current status without changes", () => {
    expect(statusAtFactory([], "done")(0)).toBe("done");
  });
});
