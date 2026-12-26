import type { TimelineEntry } from "@multica/core/types";
import { isActiveCommentRun, type CommentRun } from "../components/comment-runs";

/** The rows this fold reads; issue-detail's timeline items fit it. */
export type StreakItem =
  | { kind: "run"; id: string; run: CommentRun; entry?: TimelineEntry }
  | { kind: "comment"; id: string; entry: TimelineEntry }
  | { kind: "resolved-bar"; id: string; entry: TimelineEntry }
  | { kind: "activity-group"; id: string }
  | { kind: "activity-stream"; id: string }
  | { kind: "handoff-fold-bar"; id: string }
  | { kind: "handoff-collapse-bar"; id: string };

/** The one row a folded streak keeps above its latest item. */
export interface AgentFoldItem {
  kind: "agent-fold";
  id: string;
  agentId: string;
  /** Agent items behind the fold, not counting activity rows between them. */
  count: number;
  /** Runs behind the fold that ended in failure. */
  failed: number;
  expanded: boolean;
}

/** Marks an item shown inside an expanded fold, so it renders nested. */
export type Folded<T> = T & { foldedIn?: string };

/** Two consecutive agent items are needed before a streak folds. */
export const AGENT_STREAK_MIN = 2;

export function agentFoldId(firstItemId: string): string {
  return `agent-fold:${firstItemId}`;
}

interface Author {
  agentId: string;
  /** A run still working: it may end a streak but never hides inside one. */
  active: boolean;
}

// A thread folds with its agent only when nobody else wrote in it: a person's
// reply hidden behind the fold would be easy to miss.
function threadIsAgentOnly(
  root: TimelineEntry,
  agentId: string,
  threadReplies: ReadonlyMap<string, readonly TimelineEntry[]>,
): boolean {
  return (threadReplies.get(root.id) ?? []).every(
    (reply) => reply.actor_type === "agent" && reply.actor_id === agentId,
  );
}

function authorOf(
  item: StreakItem,
  threadReplies: ReadonlyMap<string, readonly TimelineEntry[]>,
): Author | null {
  if (item.kind === "run") {
    const agentId = item.run.task.agent_id;
    if (!agentId) return null;
    if (item.entry && !threadIsAgentOnly(item.entry, agentId, threadReplies)) return null;
    return { agentId, active: isActiveCommentRun(item.run.task) };
  }
  if (item.kind === "comment") {
    const { entry } = item;
    if (entry.actor_type !== "agent" || !entry.actor_id) return null;
    if (!threadIsAgentOnly(entry, entry.actor_id, threadReplies)) return null;
    return { agentId: entry.actor_id, active: false };
  }
  return null;
}

/**
 * Fold each streak of one agent's consecutive runs and messages into a row
 * above its latest item. Activity groups between them (status changes and the
 * like) fold with the streak; anything else, a person's message or another
 * agent's work, ends it. The latest item always stays in view, and so does a
 * run that is still working.
 *
 * A fold opens when `expanded` holds its id or `isTarget` names an item behind
 * it, so a deep link never lands on a hidden row; `collapsed` (folds the reader
 * closed again) wins over both.
 */
export function foldAgentStreaks<T extends StreakItem>(
  items: readonly T[],
  {
    threadReplies,
    expanded,
    collapsed,
    isTarget,
  }: {
    threadReplies: ReadonlyMap<string, readonly TimelineEntry[]>;
    expanded: ReadonlySet<string>;
    collapsed?: ReadonlySet<string>;
    isTarget?: (item: T) => boolean;
  },
): (Folded<T> | AgentFoldItem)[] {
  const out: (Folded<T> | AgentFoldItem)[] = [];
  let i = 0;
  while (i < items.length) {
    const first = items[i]!;
    const author = authorOf(first, threadReplies);
    if (!author || author.active) {
      out.push(first);
      i += 1;
      continue;
    }

    let members = 1;
    let latest = i;
    for (let j = i + 1; j < items.length; j += 1) {
      const item = items[j]!;
      if (item.kind === "activity-group") continue;
      const next = authorOf(item, threadReplies);
      if (!next || next.agentId !== author.agentId) break;
      members += 1;
      latest = j;
      if (next.active) break;
    }

    if (members < AGENT_STREAK_MIN) {
      out.push(first);
      i += 1;
      continue;
    }

    const hidden = items.slice(i, latest);
    const id = agentFoldId(first.id);
    const open = !collapsed?.has(id) && (expanded.has(id) || (!!isTarget && hidden.some(isTarget)));
    out.push({
      kind: "agent-fold",
      id,
      agentId: author.agentId,
      count: members - 1,
      failed: hidden.filter((item) => item.kind === "run" && item.run.task.status === "failed").length,
      expanded: open,
    });
    if (open) for (const item of hidden) out.push({ ...item, foldedIn: id });
    out.push(items[latest]!);
    i = latest + 1;
  }
  return out;
}
