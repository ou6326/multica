"use client";

import { useWorkspaceId } from "@multica/core/hooks";
import { useIssueStatuses } from "@multica/core/issue-statuses/hooks";
import { useStatusLabel } from "../utils/status-label";
import { StatusIcon } from "./status-icon";

/**
 * The status as the card's node on the timeline rail, in a clear circle the
 * line stops at. Earlier cards' statuses are history, so they show faded.
 */
export function RailIssueStatus({ status, past = false }: { status: string; past?: boolean }) {
  const wsId = useWorkspaceId();
  const label = useStatusLabel(wsId)(status);
  const { categoryOf, colorOf, iconOf } = useIssueStatuses(wsId);
  // Pinned with the card's header: a sticky strip taking no room, so the node
  // rides at the top while the card scrolls. The node sits 15px below the
  // card's top edge; the strip runs 15px past the node's bottom plus the 12px
  // gap under the card, so the node lets go 15px above the card's bottom edge,
  // mirroring where it started.
  return (
    <div aria-hidden className="pointer-events-none sticky top-0 z-30 -mb-[62px] h-[62px] max-md:hidden">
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
      {/* Its name sits to the node's left, in the gutter outside the column. */}
      <span
        className={past
          ? "absolute right-[calc(100%+34px)] top-[16px] whitespace-nowrap text-label leading-[18px] text-muted-foreground/50"
          : "absolute right-[calc(100%+34px)] top-[16px] whitespace-nowrap text-label leading-[18px] text-muted-foreground"}
        data-rail-status-label
      >
        {label}
      </span>
    </div>
  );
}
