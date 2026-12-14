// @vitest-environment node

import { describe, expect, it } from "vitest";
import type { Issue, IssueBlocker } from "@multica/core/types";
import { collectDependencyGraph, layoutDependencyGraph } from "./dependency-graph";

function makeIssue(id: string, overrides: Partial<Issue> = {}): Issue {
  const number = Number(id.replace(/\D/g, "")) || 1;
  return {
    id,
    workspace_id: "ws-1",
    number,
    identifier: `MUL-${number}`,
    title: `Issue ${id}`,
    description: null,
    status: "todo",
    priority: "none",
    assignee_type: null,
    assignee_id: null,
    creator_type: "member",
    creator_id: "user-1",
    parent_issue_id: null,
    project_id: null,
    position: number,
    stage: null,
    start_date: null,
    due_date: null,
    labels: [],
    metadata: {},
    properties: {},
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function ref(issue: Issue, via = "manual"): IssueBlocker {
  return {
    id: issue.id,
    identifier: issue.identifier,
    title: issue.title,
    status: issue.status,
    via,
    closed: issue.status === "done" || issue.status === "cancelled",
  };
}

/** Wires `blocked_by` / `blocking` both ways from blocker → waiter pairs. */
function world(issues: Issue[], edges: Array<[string, string, string?]>) {
  const byId = new Map(issues.map((issue) => [issue.id, { ...issue, blocked_by: [], blocking: [] } as Issue]));
  for (const [from, to, via] of edges) {
    const blocker = byId.get(from)!;
    const waiter = byId.get(to)!;
    waiter.blocked_by!.push(ref(blocker, via));
    blocker.blocking!.push(ref(waiter, via));
  }
  const reads: string[] = [];
  const fetchIssue = async (id: string) => {
    reads.push(id);
    const issue = byId.get(id);
    if (!issue) throw new Error(`no access to ${id}`);
    return issue;
  };
  return { fetchIssue, reads };
}

describe("collectDependencyGraph", () => {
  it("walks blockers and dependents in both directions", async () => {
    const a = makeIssue("i1");
    const b = makeIssue("i2", { priority: "high" });
    const c = makeIssue("i3");
    const d = makeIssue("i4");
    const { fetchIssue } = world([a, b, c, d], [
      ["i1", "i2"],
      ["i2", "i3", "stage"],
      ["i4", "i1"],
    ]);

    const graph = await collectDependencyGraph("i2", fetchIssue);

    expect([...graph.nodes.keys()].toSorted()).toEqual(["i1", "i2", "i3", "i4"]);
    expect(graph.nodes.get("i2")).toMatchObject({ root: true, priority: "high", unexplored: false });
    expect(graph.edges.toSorted((x, y) => x.from.localeCompare(y.from))).toEqual([
      { from: "i1", to: "i2", via: "manual", closed: false },
      { from: "i2", to: "i3", via: "stage", closed: false },
      { from: "i4", to: "i1", via: "manual", closed: false },
    ]);
    expect(graph.truncated).toBe(false);
  });

  it("reads each issue once and records each edge once", async () => {
    const a = makeIssue("i1");
    const b = makeIssue("i2");
    const c = makeIssue("i3");
    const { fetchIssue, reads } = world([a, b, c], [
      ["i1", "i2"],
      ["i1", "i3"],
      ["i2", "i3"],
    ]);

    const graph = await collectDependencyGraph("i1", fetchIssue);

    expect(reads.toSorted()).toEqual(["i1", "i2", "i3"]);
    expect(graph.edges).toHaveLength(3);
  });

  it("marks an edge closed when its blocker finished", async () => {
    const a = makeIssue("i1", { status: "done" });
    const b = makeIssue("i2");
    const { fetchIssue } = world([a, b], [["i1", "i2"]]);

    const graph = await collectDependencyGraph("i2", fetchIssue);

    expect(graph.nodes.get("i1")!.closed).toBe(true);
    expect(graph.edges[0]).toMatchObject({ from: "i1", to: "i2", closed: true });
  });

  it("stops at the depth limit and leaves the far ends unexplored", async () => {
    const issues = [1, 2, 3, 4].map((n) => makeIssue(`i${n}`));
    const { fetchIssue, reads } = world(issues, [
      ["i1", "i2"],
      ["i2", "i3"],
      ["i3", "i4"],
    ]);

    const graph = await collectDependencyGraph("i1", fetchIssue, { maxDepth: 1 });

    expect(reads.toSorted()).toEqual(["i1", "i2"]);
    expect(graph.nodes.get("i3")).toMatchObject({ unexplored: true });
    expect(graph.nodes.has("i4")).toBe(false);
    expect(graph.truncated).toBe(true);
  });

  it("stops at the node limit", async () => {
    const issues = [1, 2, 3, 4].map((n) => makeIssue(`i${n}`));
    const { fetchIssue, reads } = world(issues, [
      ["i1", "i2"],
      ["i1", "i3"],
      ["i1", "i4"],
    ]);

    const graph = await collectDependencyGraph("i1", fetchIssue, { maxNodes: 2 });

    expect(reads).toHaveLength(2);
    expect(graph.nodes.size).toBe(4);
    expect(graph.truncated).toBe(true);
  });

  it("keeps an unreadable neighbour as an unexplored node", async () => {
    const a = makeIssue("i1");
    const hidden = makeIssue("i9");
    const { fetchIssue } = world([a, hidden], [["i9", "i1"]]);
    const readable = async (id: string) => {
      if (id === "i9") throw new Error("forbidden");
      return fetchIssue(id);
    };

    const graph = await collectDependencyGraph("i1", readable);

    expect(graph.nodes.get("i9")).toMatchObject({ unexplored: true, identifier: "MUL-9" });
    expect(graph.edges).toEqual([{ from: "i9", to: "i1", via: "manual", closed: false }]);
  });

  it("fails when the root cannot be read", async () => {
    await expect(
      collectDependencyGraph("missing", async () => {
        throw new Error("gone");
      }),
    ).rejects.toThrow("gone");
  });
});

describe("layoutDependencyGraph", () => {
  it("places each issue one column right of its latest blocker", async () => {
    const issues = [1, 2, 3, 4].map((n) => makeIssue(`i${n}`));
    const { fetchIssue } = world(issues, [
      ["i1", "i2"],
      ["i2", "i4"],
      ["i3", "i4"],
    ]);
    const graph = await collectDependencyGraph("i4", fetchIssue);

    const { layers, position } = layoutDependencyGraph(graph);

    expect(layers).toHaveLength(3);
    expect(position.get("i1")!.layer).toBe(0);
    expect(position.get("i3")!.layer).toBe(0);
    expect(position.get("i2")!.layer).toBe(1);
    expect(position.get("i4")!.layer).toBe(2);
  });

  it("terminates on a cycle", () => {
    const nodes = new Map(
      ["a", "b", "c"].map((id, index) => [
        id,
        {
          id,
          identifier: `MUL-${index + 1}`,
          title: id,
          status: "todo",
          priority: null,
          closed: false,
          root: id === "a",
          unexplored: false,
        },
      ]),
    );
    const edges = [
      { from: "a", to: "b", via: "manual", closed: false },
      { from: "b", to: "c", via: "manual", closed: false },
      { from: "c", to: "a", via: "manual", closed: false },
    ];

    const { layers, position } = layoutDependencyGraph({ nodes, edges });

    expect(position.size).toBe(3);
    expect(layers.flat().toSorted()).toEqual(["a", "b", "c"]);
  });

  it("orders a column by where its blockers sit", () => {
    const node = (id: string, identifier: string) => ({
      id,
      identifier,
      title: id,
      status: "todo",
      priority: null,
      closed: false,
      root: false,
      unexplored: false,
    });
    const nodes = new Map([
      ["a", node("a", "MUL-1")],
      ["b", node("b", "MUL-2")],
      // Sorts first by identifier but waits on the lower blocker.
      ["x", node("x", "MUL-3")],
      ["y", node("y", "MUL-4")],
    ]);
    const edges = [
      { from: "b", to: "x", via: "manual", closed: false },
      { from: "a", to: "y", via: "manual", closed: false },
    ];

    const { layers } = layoutDependencyGraph({ nodes, edges });

    expect(layers[0]).toEqual(["a", "b"]);
    expect(layers[1]).toEqual(["y", "x"]);
  });
});
