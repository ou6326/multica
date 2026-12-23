import type { TimelineEntry } from "@multica/core/types";

interface StatusChange {
  at: number;
  from: string;
  to: string;
}

/**
 * The issue's status at any moment, read from its status-change activities:
 * the target of the last change by then, the source of the first change before
 * any, and the current status when no change is on record.
 */
export function statusAtFactory(
  timeline: readonly TimelineEntry[],
  current: string,
): (at: number) => string {
  const changes: StatusChange[] = [];
  for (const entry of timeline) {
    if (entry.type !== "activity" || entry.action !== "status_changed") continue;
    const details = (entry.details ?? {}) as Record<string, unknown>;
    const to = typeof details.to === "string" ? details.to : "";
    if (!to) continue;
    const from = typeof details.from === "string" ? details.from : "";
    const at = Date.parse(entry.created_at);
    if (Number.isFinite(at)) changes.push({ at, from, to });
  }
  changes.sort((a, b) => a.at - b.at);
  return (at) => {
    let status = changes[0]?.from || (changes.length === 0 ? current : "");
    for (const change of changes) {
      if (change.at > at) break;
      status = change.to;
    }
    return status || current;
  };
}
