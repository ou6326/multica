"use client";

import type { ReactNode } from "react";
import type { TimelineEntry } from "@multica/core/types";
import { useActorName } from "@multica/core/workspace/hooks";
import { Loader2 } from "@multica/ui/icons";
import { cn } from "@multica/ui/lib/utils";
import { useT } from "../../i18n";
import { runOutcomeLabel } from "../../agents/components/tabs/task-failure";
import { redactSecrets } from "../../common/task-transcript/redact";
import { isActiveCommentRun, type CommentRun } from "./comment-runs";
import { collapsedRunRows, type CollapsedRunRow } from "./collapsed-run-rows";
import { TaskStatusIcon } from "./task-status-icon";
import { useStatusLabel } from "./task-run-labels";

/**
 * The run lines a collapsed thread keeps under its header, drawn as a
 * vertical timeline that grows down from the author's avatar: one node per
 * run, with who ran, how it ended, and the start of what it said. Expanding
 * the thread shows the full run blocks instead.
 */
export function CollapsedRunSummary({ runs, replies, className }: {
  runs: readonly CommentRun[];
  replies: readonly TimelineEntry[];
  className?: string;
}) {
  const { t } = useT("issues");
  const { rows, hidden } = collapsedRunRows(runs, replies);
  if (rows.length === 0) return null;
  return (
    <ol className={cn("flex flex-col gap-1", className)} aria-label={t(($) => $.comment.collapsed_runs.label)}>
      {hidden > 0 && (
        <TimelineRow first>
          <span aria-hidden className="size-1.5 rounded-full bg-muted-foreground/50" />
          <span className="text-caption text-muted-foreground">
            {t(($) => $.comment.collapsed_runs.earlier, { count: hidden })}
          </span>
        </TimelineRow>
      )}
      {rows.map((row, i) => <CollapsedRunLine key={row.run.task.id} row={row} first={hidden === 0 && i === 0} />)}
    </ol>
  );
}

/**
 * One timeline row. The gutter is as wide as the header's avatar (24px), so
 * its centre sits under the avatar's centre; the line segment joins this
 * node to the one above it (or to the avatar for the first row).
 */
function TimelineRow({ first, children }: { first: boolean; children: [ReactNode, ReactNode] }) {
  const [node, content] = children;
  return (
    <li className="relative flex min-w-0 items-center gap-2.5 text-label">
      <span aria-hidden className={cn("absolute bottom-1/2 left-[11.5px] w-px bg-border", first ? "-top-2" : "-top-1")} />
      <span className="relative z-10 flex w-6 shrink-0 items-center justify-center">
        <span className="flex items-center justify-center rounded-full bg-card">{node}</span>
      </span>
      {content}
    </li>
  );
}

function CollapsedRunLine({ row, first }: { row: CollapsedRunRow; first: boolean }) {
  const { t: tAgents } = useT("agents");
  const { getActorName } = useActorName();
  const { task } = row.run;
  const status = useStatusLabel(task.status);
  const ended = task.status === "failed" || task.status === "cancelled";
  const statusText = (ended ? runOutcomeLabel(task, tAgents) : null) ?? status;
  const preview = row.preview ? redactSecrets(row.preview) : "";
  return (
    <TimelineRow first={first}>
      {isActiveCommentRun(task)
        ? <Loader2 aria-hidden className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" />
        : <TaskStatusIcon status={task.status} />}
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="shrink-0 font-medium">{getActorName("agent", task.agent_id)}</span>
        <span className={cn("shrink-0", task.status === "failed" ? "text-destructive" : "text-muted-foreground")}>
          {statusText}
        </span>
        {preview && <span className="min-w-0 flex-1 truncate text-muted-foreground">{preview}</span>}
      </span>
    </TimelineRow>
  );
}
