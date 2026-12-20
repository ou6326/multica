// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AgentTask, TimelineEntry } from "@multica/core/types";
import type { CommentRun } from "../components/comment-runs";
import { agentFoldId, foldAgentStreaks, type StreakItem } from "./agent-streaks";

function run(id: string, agent: string, status: AgentTask["status"] = "failed"): StreakItem {
  const task: AgentTask = {
    id,
    agent_id: agent,
    runtime_id: "runtime",
    issue_id: "issue",
    status,
    priority: 0,
    created_at: "2026-12-19T00:00:00Z",
    started_at: null,
    dispatched_at: null,
    completed_at: status === "running" ? null : "2026-12-19T00:01:00Z",
    result: null,
    error: status === "failed" ? "boom" : null,
  };
  const value: CommentRun = { task, hasReply: false };
  return { kind: "run", id, run: value };
}

function entry(id: string, actorType: string, actorId: string): TimelineEntry {
  return { type: "comment", id, actor_type: actorType, actor_id: actorId, created_at: "2026-12-19T00:00:00Z", content: id };
}

function comment(id: string, actorType: string, actorId: string): StreakItem {
  return { kind: "comment", id, entry: entry(id, actorType, actorId) };
}

const activity = (id: string): StreakItem => ({ kind: "activity-group", id });
const none = new Map<string, TimelineEntry[]>();
const ids = (items: readonly { id: string; foldedIn?: string }[]) =>
  items.map((item) => (item.foldedIn ? `${item.id}<${item.foldedIn}` : item.id));

describe("foldAgentStreaks", () => {
  it("folds one agent's consecutive runs behind a row above the latest", () => {
    const items = [comment("c1", "member", "owen"), run("r1", "claude"), activity("a1"), run("r2", "claude")];
    const out = foldAgentStreaks(items, { threadReplies: none, expanded: new Set() });
    expect(ids(out)).toEqual(["c1", agentFoldId("r1"), "r2"]);
    expect(out[1]).toMatchObject({ kind: "agent-fold", agentId: "claude", count: 1, failed: 1, expanded: false });
  });

  it("shows the folded items nested when the fold is open", () => {
    const items = [run("r1", "claude"), activity("a1"), comment("c2", "agent", "claude"), run("r3", "claude")];
    const fold = agentFoldId("r1");
    const out = foldAgentStreaks(items, { threadReplies: none, expanded: new Set([fold]) });
    expect(ids(out)).toEqual([fold, `r1<${fold}`, `a1<${fold}`, `c2<${fold}`, "r3"]);
    expect(out[0]).toMatchObject({ count: 2, failed: 1, expanded: true });
  });

  it("ends a streak at a person's message or another agent", () => {
    const items = [run("r1", "claude"), comment("c1", "member", "owen"), run("r2", "claude"), run("r3", "codex")];
    const out = foldAgentStreaks(items, { threadReplies: none, expanded: new Set() });
    expect(ids(out)).toEqual(["r1", "c1", "r2", "r3"]);
  });

  it("leaves activities after the latest item outside the fold", () => {
    const items = [run("r1", "claude"), run("r2", "claude"), activity("a1")];
    const out = foldAgentStreaks(items, { threadReplies: none, expanded: new Set() });
    expect(ids(out)).toEqual([agentFoldId("r1"), "r2", "a1"]);
  });

  it("never hides a run that is still working", () => {
    const working = [run("r1", "claude", "running"), run("r2", "claude")];
    expect(ids(foldAgentStreaks(working, { threadReplies: none, expanded: new Set() }))).toEqual(["r1", "r2"]);

    const latest = [run("r1", "claude"), run("r2", "claude", "running"), run("r3", "claude")];
    expect(ids(foldAgentStreaks(latest, { threadReplies: none, expanded: new Set() })))
      .toEqual([agentFoldId("r1"), "r2", "r3"]);
  });

  it("keeps a thread someone else replied in out of the fold", () => {
    const replies = new Map([["c1", [entry("reply", "member", "owen")]]]);
    const items = [comment("c1", "agent", "claude"), run("r2", "claude")];
    expect(ids(foldAgentStreaks(items, { threadReplies: replies, expanded: new Set() }))).toEqual(["c1", "r2"]);
  });

  it("opens the fold that holds a deep-link target", () => {
    const items = [run("r1", "claude"), run("r2", "claude")];
    const out = foldAgentStreaks(items, {
      threadReplies: none,
      expanded: new Set(),
      isTarget: (item) => item.id === "r1",
    });
    expect(ids(out)).toEqual([agentFoldId("r1"), `r1<${agentFoldId("r1")}`, "r2"]);
  });

  it("keeps a fold the reader closed shut, even over a deep-link target", () => {
    const items = [run("r1", "claude"), run("r2", "claude")];
    const fold = agentFoldId("r1");
    const out = foldAgentStreaks(items, {
      threadReplies: none,
      expanded: new Set([fold]),
      collapsed: new Set([fold]),
      isTarget: (item) => item.id === "r1",
    });
    expect(ids(out)).toEqual([fold, "r2"]);
  });
});
