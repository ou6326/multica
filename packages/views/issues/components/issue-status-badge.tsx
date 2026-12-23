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
