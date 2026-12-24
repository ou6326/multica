"use client";

import { useWorkspaceId } from "@multica/core/hooks";
import { useIssueStatuses } from "@multica/core/issue-statuses/hooks";
import { useStatusLabel } from "../utils/status-label";
import { StatusIcon } from "./status-icon";

/**
 * The issue's status as it stood after a card's work, in the card's header.
 * The header pins while the card scrolls, so the status stays in view with it.
 */
export function HeaderIssueStatus({ status }: { status: string }) {
  const wsId = useWorkspaceId();
  const label = useStatusLabel(wsId)(status);
  const { categoryOf, colorOf, iconOf } = useIssueStatuses(wsId);
  return (
    <span className="inline-flex min-w-0 shrink items-center gap-1 text-label text-muted-foreground" data-header-status={status}>
      <StatusIcon
        status={status}
        category={categoryOf(status)}
        color={colorOf(status)}
        icon={iconOf(status)}
        className="h-3.5 w-3.5 shrink-0"
      />
      <span className="truncate">{label}</span>
    </span>
  );
}

/**
 * The status as the card's node on the timeline rail, in a clear circle the
 * line stops at. Earlier cards' statuses are history, so they show faded.
 */
export function RailIssueStatus({ status, past = false }: { status: string; past?: boolean }) {
  const wsId = useWorkspaceId();
  const { categoryOf, colorOf, iconOf } = useIssueStatuses(wsId);
  // Pinned with the card's header: a sticky strip as tall as the header, taking
  // no room, so the node rides at the top while the card scrolls.
  return (
    <div aria-hidden className="pointer-events-none sticky top-0 z-30 -mb-10 h-10 max-md:hidden">
      <span
        className="absolute -left-[30px] top-[15px] grid size-5 place-items-center rounded-full bg-background"
        data-rail-node
        data-rail-status={status}
        data-rail-past={past ? "" : undefined}
      >
        <StatusIcon
          status={status}
          category={categoryOf(status)}
          color={colorOf(status)}
          icon={iconOf(status)}
          className={past ? "h-4 w-4 shrink-0 opacity-40" : "h-4 w-4 shrink-0"}
        />
      </span>
    </div>
  );
}
