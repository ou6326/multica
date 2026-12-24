"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useWorkspaceId } from "@multica/core/hooks";
import { useIssueStatuses } from "@multica/core/issue-statuses/hooks";
import { useStatusLabel } from "../utils/status-label";
import { StatusIcon } from "./status-icon";

/** The node's 15px inset from the card's top, its 20px circle, and the same 15px to spare. */
const RAIL_STRIP_MIN = 50;

/**
 * The status as the card's node on the timeline rail, in a clear circle the
 * line stops at. Earlier cards' statuses are history, so they show faded.
 */
export function RailIssueStatus({ status, past = false }: { status: string; past?: boolean }) {
  const wsId = useWorkspaceId();
  const label = useStatusLabel(wsId)(status);
  const { categoryOf, colorOf, iconOf } = useIssueStatuses(wsId);
  // Pinned with the card's header: a sticky strip taking no room inside the
  // card's own box, so the node rides at the top while the card scrolls, beside
  // whichever header is pinned. The strip runs from the card's top to the
  // bottom of the last header's reach plus that header's height, so the node
  // lets go together with the last pinned header, not at the card's bottom
  // edge (the reply box and anything after the last message sit below it).
  const stripRef = useRef<HTMLDivElement>(null);
  const [reach, setReach] = useState(RAIL_STRIP_MIN);
  useLayoutEffect(() => {
    const box = stripRef.current?.parentElement?.parentElement;
    if (!box || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const headers = box.querySelectorAll<HTMLElement>("[data-sticky-header]");
      const last = headers[headers.length - 1];
      const scope = last?.parentElement;
      if (!last || !scope) return setReach(RAIL_STRIP_MIN);
      const below = box.getBoundingClientRect().bottom - scope.getBoundingClientRect().bottom;
      setReach(Math.max(RAIL_STRIP_MIN, Math.round(below + last.offsetHeight)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  // The strip pins inside an overlay laid exactly over the card, not by a
  // negative margin: a sticky box may travel until its margin box meets the
  // bottom, so a margin that cancels its height would let it run that far
  // past the card.
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-30 max-md:hidden">
    <div ref={stripRef} className="sticky top-0" style={{ height: reach }}>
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
    </div>
  );
}
