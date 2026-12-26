"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@multica/core/appearance";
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
      const headers = box.querySelectorAll<HTMLElement>("[data-comment-sticky-header]");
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
  // The node and its name form one button that takes you back to the top of
  // the card, which a long thread otherwise has few ways to reach.
  const jumpToCard = () => {
    const box = stripRef.current?.parentElement?.parentElement;
    if (!box) return;
    box.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };
  return (
    <div className="pointer-events-none absolute inset-0 z-30 max-md:hidden">
    <div ref={stripRef} className="sticky top-0" style={{ height: reach }}>
      <button
        type="button"
        onClick={jumpToCard}
        title={label}
        aria-label={label}
        className="group/rail pointer-events-auto absolute right-[calc(100%+10px)] top-[15px] flex items-center gap-1 rounded-md pl-1.5 text-label leading-[18px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        data-rail-jump
      >
        <span
          className={past
            ? "whitespace-nowrap text-muted-foreground/50 transition-colors group-hover/rail:text-foreground group-focus-visible/rail:text-foreground"
            : "whitespace-nowrap text-muted-foreground transition-colors group-hover/rail:text-foreground group-focus-visible/rail:text-foreground"}
          data-rail-status-label
        >
          {label}
        </span>
        <span
          className="grid size-5 place-items-center rounded-full bg-background ring-surface-border transition-shadow group-hover/rail:ring-1 group-focus-visible/rail:ring-1"
          data-rail-node
          data-rail-status={status}
          data-rail-past={past ? "" : undefined}
        >
          <StatusIcon
            status={status}
            category={categoryOf(status)}
            color={colorOf(status)}
            icon={iconOf(status)}
            className={past
              ? "h-4 w-4 shrink-0 opacity-40 transition-opacity group-hover/rail:opacity-100 group-focus-visible/rail:opacity-100"
              : "h-4 w-4 shrink-0"}
          />
        </span>
      </button>
    </div>
    </div>
  );
}
