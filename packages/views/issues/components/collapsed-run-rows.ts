import type { TimelineEntry } from "@multica/core/types";
import { commentRunOutput, type CommentRun } from "./comment-runs";

export interface CollapsedRunRow {
  run: CommentRun;
  /** The start of what the run said: its reply, its output, or its error. */
  preview: string;
}

const PREVIEW_CHARS = 80;
/** A collapsed thread shows its latest runs; older ones fold into a count. */
export const COLLAPSED_RUN_LIMIT = 3;

function clip(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim().slice(0, PREVIEW_CHARS);
}

/**
 * One line per run for a collapsed thread, oldest first, so the card keeps
 * the thread's run history in view once its body and replies are folded.
 */
export function collapsedRunRows(
  runs: readonly CommentRun[],
  replies: readonly TimelineEntry[],
  limit = COLLAPSED_RUN_LIMIT,
): { rows: CollapsedRunRow[]; hidden: number } {
  const byId = new Map(replies.map((reply) => [reply.id, reply]));
  const ordered = [...runs].sort((a, b) => a.task.created_at.localeCompare(b.task.created_at) || a.task.id.localeCompare(b.task.id));
  const rows = ordered.map((run) => {
    const reply = run.hasReply && run.commentId ? byId.get(run.commentId) : undefined;
    const ended = run.task.status === "failed" || run.task.status === "cancelled";
    const preview = clip(reply?.content) || clip(commentRunOutput(run.task)) || (ended ? clip(run.task.error) : "");
    return { run, preview };
  });
  const hidden = Math.max(0, rows.length - Math.max(0, limit));
  return { rows: rows.slice(hidden), hidden };
}
