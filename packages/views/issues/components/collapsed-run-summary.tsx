"use client";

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
 * The run lines a collapsed thread keeps under its header: who ran, how it
 * ended, and the start of what it said. Expanding the thread shows the full
 * run blocks instead.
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
    <ul className={cn("flex flex-col gap-1", className)} aria-label={t(($) => $.comment.collapsed_runs.label)}>
      {hidden > 0 && (
        <li className="text-caption text-muted-foreground">
          {t(($) => $.comment.collapsed_runs.earlier, { count: hidden })}
        </li>
      )}
      {rows.map((row) => <CollapsedRunLine key={row.run.task.id} row={row} />)}
    </ul>
  );
}

function CollapsedRunLine({ row }: { row: CollapsedRunRow }) {
  const { t: tAgents } = useT("agents");
  const { getActorName } = useActorName();
  const { task } = row.run;
  const status = useStatusLabel(task.status);
  const ended = task.status === "failed" || task.status === "cancelled";
  const statusText = (ended ? runOutcomeLabel(task, tAgents) : null) ?? status;
  const preview = row.preview ? redactSecrets(row.preview) : "";
  return (
    <li className="flex min-w-0 items-center gap-1.5 text-label">
      {isActiveCommentRun(task)
        ? <Loader2 aria-hidden className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" />
        : <TaskStatusIcon status={task.status} />}
      <span className="shrink-0 font-medium">{getActorName("agent", task.agent_id)}</span>
      <span className={cn("shrink-0", task.status === "failed" ? "text-destructive" : "text-muted-foreground")}>
        {statusText}
      </span>
      {preview && <span className="min-w-0 flex-1 truncate text-muted-foreground">{preview}</span>}
    </li>
  );
}
