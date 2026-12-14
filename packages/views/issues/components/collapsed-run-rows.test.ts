// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AgentTask, TimelineEntry } from "@multica/core/types";
import type { CommentRun } from "./comment-runs";
import { collapsedRunRows } from "./collapsed-run-rows";

function run(id: string, created_at: string, overrides: Partial<AgentTask> = {}, extra: Partial<CommentRun> = {}): CommentRun {
  return {
    task: { id, agent_id: "agent", runtime_id: "runtime", issue_id: "issue", status: "completed", priority: 0,
      created_at, started_at: null, dispatched_at: null, completed_at: null, result: null, error: null, ...overrides },
    anchorCommentId: "root", hasReply: false, ...extra,
  };
}
function reply(id: string, content: string): TimelineEntry {
  return { id, type: "comment", actor_type: "agent", actor_id: "agent", content, created_at: "2026-12-14T00:10:00Z", parent_id: "root" };
}

describe("collapsedRunRows", () => {
  it("lists runs oldest first with the start of each reply, output or error", () => {
    const failed = run("a", "2026-12-14T00:01:00Z", { status: "failed", error: "model   is not\navailable" });
    const answered = run("c", "2026-12-14T00:03:00Z", {}, { hasReply: true, commentId: "r1" });
    const running = run("b", "2026-12-14T00:02:00Z", { status: "running" });
    const { rows, hidden } = collapsedRunRows([answered, failed, running], [reply("r1", "Done.\n\nI changed three files.")]);
    expect(hidden).toBe(0);
    expect(rows.map((row) => [row.run.task.id, row.preview])).toEqual([
      ["a", "model is not available"],
      ["b", ""],
      ["c", "Done. I changed three files."],
    ]);
  });

  it("keeps the latest runs and counts the earlier ones", () => {
    const runs = ["1", "2", "3", "4", "5"].map((n) => run(n, `2026-12-14T00:0${n}:00Z`));
    const { rows, hidden } = collapsedRunRows(runs, []);
    expect(hidden).toBe(2);
    expect(rows.map((row) => row.run.task.id)).toEqual(["3", "4", "5"]);
  });

  it("clips a long preview", () => {
    const long = "x".repeat(200);
    const { rows } = collapsedRunRows([run("a", "2026-12-14T00:01:00Z", {}, { hasReply: true, commentId: "r" })], [reply("r", long)]);
    expect(rows[0]!.preview).toHaveLength(80);
  });
});
