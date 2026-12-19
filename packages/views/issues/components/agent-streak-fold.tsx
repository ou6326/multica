"use client";

import { useActorName } from "@multica/core/workspace/hooks";
import { ChevronRight } from "@multica/ui/icons";
import { cn } from "@multica/ui/lib/utils";
import { useT } from "../../i18n";
import { ActorAvatar } from "../../common/actor-avatar";
import type { AgentFoldItem } from "../utils/agent-streaks";

/**
 * The row an agent's streak of runs and messages folds behind, sitting above
 * its latest item: who, how many earlier items, how many of them failed.
 * Opening it shows those items nested under it, in order.
 */
export function AgentStreakFold({ fold, onToggle }: {
  fold: AgentFoldItem;
  onToggle: (id: string, expanded: boolean) => void;
}) {
  const { t } = useT("issues");
  const { getActorName } = useActorName();
  return (
    <div className="pb-2 px-4 max-md:px-3" data-agent-fold>
      <button
        type="button"
        aria-expanded={fold.expanded}
        onClick={() => onToggle(fold.id, !fold.expanded)}
        className="-mx-2 flex w-[calc(100%+1rem)] min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-label text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight
          className={cn(
            "h-3 w-3 shrink-0 text-faint-foreground transition-transform duration-150 ease-ui-out motion-reduce:transition-none",
            fold.expanded && "rotate-90",
          )}
        />
        <ActorAvatar actorType="agent" actorId={fold.agentId} profileRequiresDirectoryEntry size="xs" />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium text-foreground">{getActorName("agent", fold.agentId)}</span>
          {" · "}
          {t(($) => $.timeline.agent_streak_earlier, { count: fold.count })}
          {fold.failed > 0 && (
            <>
              {" · "}
              <span className="text-destructive">
                {t(($) => $.timeline.agent_streak_failed, { count: fold.failed })}
              </span>
            </>
          )}
        </span>
      </button>
    </div>
  );
}
