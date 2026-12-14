import type { Issue, IssueBlocker, IssuePriority } from "@multica/core/types";
import { issueBehavesAsAny } from "@multica/core/issues";

/**
 * Dependency graph around one issue, built from the blocker edges the issue
 * detail read carries (`blocked_by` and `blocking`). An edge points from the
 * blocker to the issue that waits for it, so the graph reads left to right in
 * the order the work has to happen.
 */
export interface DependencyNode {
  id: string;
  identifier: string;
  title: string;
  status: string;
  /** Unknown for an issue only seen as the far end of an edge. */
  priority: IssuePriority | null;
  /** Done or cancelled: it no longer holds anything up. */
  closed: boolean;
  /** The issue the graph was opened from. */
  root: boolean;
  /** Seen only as an edge end: its own relations were not read, because it
   *  is past the depth or node limit, or the reader cannot open it. */
  unexplored: boolean;
}

export interface DependencyEdge {
  /** The blocker. */
  from: string;
  /** The issue waiting for it. */
  to: string;
  /** "manual" for a blocker someone added, "stage" for one a parent's stages
   *  create. */
  via: string;
  /** The blocker has finished, so the edge no longer holds anything up. */
  closed: boolean;
}

export interface DependencyGraph {
  nodes: Map<string, DependencyNode>;
  edges: DependencyEdge[];
  /** Some issues were left unexplored because of the depth or node limit. */
  truncated: boolean;
}

export interface CollectDependencyGraphOptions {
  /** Hops from the root in either direction. */
  maxDepth?: number;
  /** Issues whose relations are read, the root included. */
  maxNodes?: number;
}

export const DEPENDENCY_GRAPH_DEFAULT_DEPTH = 4;
export const DEPENDENCY_GRAPH_DEFAULT_NODES = 60;

function nodeFromIssue(issue: Issue, root: boolean): DependencyNode {
  return {
    id: issue.id,
    identifier: issue.identifier,
    title: issue.title,
    status: issue.status,
    priority: issue.priority ?? null,
    closed: issueBehavesAsAny(issue, ["done", "closed"]),
    root,
    unexplored: false,
  };
}

function nodeFromRelation(relation: IssueBlocker): DependencyNode {
  return {
    id: relation.id,
    identifier: relation.identifier,
    title: relation.title,
    status: relation.status,
    priority: null,
    closed: relation.closed,
    root: false,
    unexplored: true,
  };
}

/**
 * Walks blocker edges outward from `rootId` in both directions, reading each
 * issue once through `fetchIssue`. An issue that cannot be read (deleted, or
 * in a project the reader cannot see) stays as an unexplored node built from
 * the edge data.
 */
export async function collectDependencyGraph(
  rootId: string,
  fetchIssue: (id: string) => Promise<Issue>,
  {
    maxDepth = DEPENDENCY_GRAPH_DEFAULT_DEPTH,
    maxNodes = DEPENDENCY_GRAPH_DEFAULT_NODES,
  }: CollectDependencyGraphOptions = {},
): Promise<DependencyGraph> {
  const nodes = new Map<string, DependencyNode>();
  const edges = new Map<string, DependencyEdge>();
  const explored = new Set<string>();
  let truncated = false;
  let frontier: string[] = [rootId];

  const addEdge = (from: string, to: string, relation: IssueBlocker, blockerClosed: boolean) => {
    const key = `${from}->${to}`;
    if (edges.has(key)) return;
    edges.set(key, { from, to, via: relation.via, closed: blockerClosed });
  };
  const remember = (relation: IssueBlocker) => {
    if (!nodes.has(relation.id)) nodes.set(relation.id, nodeFromRelation(relation));
  };

  for (let depth = 0; depth <= maxDepth && frontier.length > 0; depth += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      if (explored.has(id)) continue;
      if (explored.size >= maxNodes) {
        truncated = true;
        break;
      }
      explored.add(id);
      let issue: Issue;
      try {
        issue = await fetchIssue(id);
      } catch (err) {
        // The root has to load; anything else degrades to its edge data.
        if (id === rootId) throw err;
        continue;
      }
      nodes.set(id, nodeFromIssue(issue, id === rootId));
      for (const blocker of issue.blocked_by ?? []) {
        remember(blocker);
        addEdge(blocker.id, id, blocker, blocker.closed);
        if (!explored.has(blocker.id)) next.push(blocker.id);
      }
      for (const dependent of issue.blocking ?? []) {
        remember(dependent);
        addEdge(id, dependent.id, dependent, nodes.get(id)!.closed);
        if (!explored.has(dependent.id)) next.push(dependent.id);
      }
    }
    frontier = next;
  }
  if (frontier.some((id) => !explored.has(id))) truncated = true;

  // An edge recorded from the dependent's side knows whether the blocker
  // finished; one recorded from the blocker's side only knew the blocker's own
  // state. Settle every edge on the blocker node's final state.
  const settled = Array.from(edges.values()).map((edge) => ({
    ...edge,
    closed: nodes.get(edge.from)?.closed ?? edge.closed,
  }));
  return { nodes, edges: settled, truncated };
}

export interface DependencyLayout {
  /** Columns left to right; a node sits one column right of its latest
   *  blocker. */
  layers: string[][];
  /** Column and row of each node. */
  position: Map<string, { layer: number; row: number }>;
}

/**
 * Longest-path layering: blockers to the left of what waits for them. A cycle
 * (which the server should never allow) is broken at the edge that closes it,
 * so layout always terminates. Within a column, nodes follow the average row
 * of their blockers to keep edges short, ties broken by identifier.
 */
export function layoutDependencyGraph(graph: Pick<DependencyGraph, "nodes" | "edges">): DependencyLayout {
  const blockersOf = new Map<string, string[]>();
  for (const id of graph.nodes.keys()) blockersOf.set(id, []);
  for (const edge of graph.edges) {
    if (!graph.nodes.has(edge.from) || !graph.nodes.has(edge.to)) continue;
    blockersOf.get(edge.to)!.push(edge.from);
  }

  const layerOf = new Map<string, number>();
  const visiting = new Set<string>();
  const ids = Array.from(graph.nodes.keys()).toSorted((a, b) =>
    graph.nodes.get(a)!.identifier.localeCompare(graph.nodes.get(b)!.identifier, undefined, { numeric: true }),
  );
  // Iterative DFS so a long chain cannot overflow the stack.
  for (const start of ids) {
    if (layerOf.has(start)) continue;
    const stack: Array<{ id: string; next: number }> = [{ id: start, next: 0 }];
    visiting.add(start);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      const blockers = blockersOf.get(frame.id)!;
      if (frame.next < blockers.length) {
        const blocker = blockers[frame.next]!;
        frame.next += 1;
        if (layerOf.has(blocker) || visiting.has(blocker)) continue;
        visiting.add(blocker);
        stack.push({ id: blocker, next: 0 });
        continue;
      }
      let layer = 0;
      for (const blocker of blockers) {
        const blockerLayer = layerOf.get(blocker);
        // Unset means the blocker is on the current path: a cycle edge.
        if (blockerLayer !== undefined) layer = Math.max(layer, blockerLayer + 1);
      }
      layerOf.set(frame.id, layer);
      visiting.delete(frame.id);
      stack.pop();
    }
  }

  const layerCount = Math.max(0, ...layerOf.values()) + 1;
  const layers: string[][] = Array.from({ length: graph.nodes.size === 0 ? 0 : layerCount }, () => []);
  for (const id of ids) layers[layerOf.get(id)!]!.push(id);

  const position = new Map<string, { layer: number; row: number }>();
  layers.forEach((layer, layerIndex) => {
    if (layerIndex > 0) {
      const barycenter = (id: string) => {
        const rows = blockersOf.get(id)!.flatMap((blocker) => {
          const placed = position.get(blocker);
          return placed ? [placed.row] : [];
        });
        return rows.length === 0 ? Number.POSITIVE_INFINITY : rows.reduce((a, b) => a + b, 0) / rows.length;
      };
      const weight = new Map(layer.map((id) => [id, barycenter(id)]));
      layer.sort((a, b) => weight.get(a)! - weight.get(b)!);
    }
    layer.forEach((id, row) => position.set(id, { layer: layerIndex, row }));
  });
  return { layers, position };
}
