"use client";

import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@multica/ui/components/ui/dialog";
import { Spinner } from "@multica/ui/components/ui/spinner";
import { cn } from "@multica/ui/lib/utils";
import { useWorkspaceId } from "@multica/core/hooks";
import { issueDetailOptions } from "@multica/core/issues/queries";
import { useIssueStatuses } from "@multica/core/issue-statuses/hooks";
import { issueRouteRef, useWorkspacePaths } from "@multica/core/paths";
import { AppLink } from "../navigation";
import { useT } from "../i18n";
import { PriorityIcon } from "../issues/components/priority-icon";
import { StatusIcon } from "../issues/components/status-icon";
import {
  collectDependencyGraph,
  layoutDependencyGraph,
  type DependencyGraph,
  type DependencyNode,
} from "../issues/utils/dependency-graph";

const NODE_WIDTH = 224;
const NODE_HEIGHT = 56;
const COLUMN_GAP = 72;
const ROW_GAP = 16;
const PADDING = 12;

/** Reads of neighbours stay fresh for a short while, so reopening the graph
 *  or walking a dense cluster does not refetch every issue. */
const NEIGHBOUR_STALE_MS = 30_000;

/**
 * Shows an issue's blockers and dependents as a graph, several hops out in
 * both directions. The sidebar's Relations section lists only direct, open
 * relations; this answers "what is the whole chain this task sits in, and
 * what has to finish first?". Work flows left to right: an issue sits one
 * column right of the latest thing it waits for.
 */
export function IssueDependencyGraphModal({
  open = true,
  onClose,
  onOpenChangeComplete,
  data,
}: {
  open?: boolean;
  onClose: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  data: Record<string, unknown> | null;
}) {
  const { t } = useT("issues");
  const wsId = useWorkspaceId();
  const queryClient = useQueryClient();
  const issueId = typeof data?.issueId === "string" ? data.issueId : "";
  const identifier = typeof data?.identifier === "string" ? data.identifier : "";

  const graphQuery = useQuery({
    queryKey: ["issue-dependency-graph", wsId, issueId],
    enabled: !!issueId,
    // Relations change from many places; always rebuild on open.
    staleTime: 0,
    gcTime: 0,
    queryFn: () =>
      collectDependencyGraph(issueId, (id) =>
        queryClient.fetchQuery({ ...issueDetailOptions(wsId, id), staleTime: NEIGHBOUR_STALE_MS }),
      ),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>
            {identifier
              ? t(($) => $.relations.graph_title_for, { identifier })
              : t(($) => $.relations.graph_title)}
          </DialogTitle>
          <DialogDescription>{t(($) => $.relations.graph_description)}</DialogDescription>
        </DialogHeader>
        {graphQuery.isPending ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground">
            <Spinner />
          </div>
        ) : graphQuery.isError ? (
          <p role="alert" className="py-8 text-center text-label text-destructive">
            {t(($) => $.relations.graph_failed)}
          </p>
        ) : graphQuery.data.edges.length === 0 ? (
          <p className="py-8 text-center text-label text-muted-foreground">
            {t(($) => $.relations.graph_empty)}
          </p>
        ) : (
          <DependencyGraphCanvas graph={graphQuery.data} onNavigate={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DependencyGraphCanvas({
  graph,
  onNavigate,
}: {
  graph: DependencyGraph;
  onNavigate: () => void;
}) {
  const { t } = useT("issues");
  const { position, layers } = useMemo(() => layoutDependencyGraph(graph), [graph]);
  const rows = Math.max(1, ...layers.map((layer) => layer.length));
  const width = PADDING * 2 + layers.length * NODE_WIDTH + Math.max(0, layers.length - 1) * COLUMN_GAP;
  const height = PADDING * 2 + rows * NODE_HEIGHT + (rows - 1) * ROW_GAP;
  const at = (id: string) => {
    const placed = position.get(id)!;
    return {
      x: PADDING + placed.layer * (NODE_WIDTH + COLUMN_GAP),
      y: PADDING + placed.row * (NODE_HEIGHT + ROW_GAP),
    };
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="max-h-[70vh] overflow-auto rounded-md border bg-muted/30">
        <div className="relative" style={{ width, height }}>
          <svg
            className="pointer-events-none absolute inset-0 text-muted-foreground"
            width={width}
            height={height}
            aria-hidden
          >
            <defs>
              <marker
                id="dependency-arrow"
                viewBox="0 0 8 8"
                refX="7"
                refY="4"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
              </marker>
            </defs>
            {graph.edges.map((edge) => {
              if (!position.has(edge.from) || !position.has(edge.to)) return null;
              const from = at(edge.from);
              const to = at(edge.to);
              const x1 = from.x + NODE_WIDTH;
              const y1 = from.y + NODE_HEIGHT / 2;
              const x2 = to.x;
              const y2 = to.y + NODE_HEIGHT / 2;
              // A cycle edge runs right to left; give it room to turn round.
              const bend = Math.max(COLUMN_GAP / 2, Math.abs(x2 - x1) / 2);
              return (
                <path
                  key={`${edge.from}->${edge.to}`}
                  d={`M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2 - 2},${y2}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  strokeDasharray={edge.via === "stage" ? "5 4" : undefined}
                  opacity={edge.closed ? 0.35 : 0.9}
                  markerEnd="url(#dependency-arrow)"
                />
              );
            })}
          </svg>
          {[...graph.nodes.values()].map((node) => {
            const { x, y } = at(node.id);
            return (
              <DependencyNodeCard key={node.id} node={node} x={x} y={y} onNavigate={onNavigate} />
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
        <span>{t(($) => $.relations.graph_legend_flow)}</span>
        <span className="flex items-center gap-1.5">
          <svg width="22" height="6" aria-hidden className="text-muted-foreground">
            <line x1="0" y1="3" x2="22" y2="3" stroke="currentColor" strokeWidth="1.5" strokeDasharray="5 4" />
          </svg>
          {t(($) => $.relations.graph_legend_stage)}
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="22" height="6" aria-hidden className="text-muted-foreground">
            <line x1="0" y1="3" x2="22" y2="3" stroke="currentColor" strokeWidth="1.5" opacity="0.35" />
          </svg>
          {t(($) => $.relations.graph_legend_closed)}
        </span>
        {graph.truncated && <span>{t(($) => $.relations.graph_truncated)}</span>}
      </div>
    </div>
  );
}

function DependencyNodeCard({
  node,
  x,
  y,
  onNavigate,
}: {
  node: DependencyNode;
  x: number;
  y: number;
  onNavigate: () => void;
}) {
  const { t } = useT("issues");
  const wsId = useWorkspaceId();
  const paths = useWorkspacePaths();
  const { categoryOf, colorOf, iconOf } = useIssueStatuses(wsId);
  const priority = node.priority ?? "none";
  return (
    <AppLink
      href={paths.issueDetail(issueRouteRef(node))}
      onNavigateInPlace={onNavigate}
      title={node.title}
      data-priority={priority}
      className={cn(
        "absolute flex flex-col justify-center gap-0.5 rounded-md border border-l-4 bg-background px-2.5 py-1.5 text-left shadow-surface transition-colors hover:bg-accent",
        node.root && "ring-2 ring-primary",
        node.closed && "opacity-60",
        node.unexplored && "border-dashed",
      )}
      style={{
        left: x,
        top: y,
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
        borderLeftColor: `var(--color-priority-${priority})`,
      }}
    >
      <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
        <StatusIcon
          status={node.status}
          category={categoryOf(node.status)}
          color={colorOf(node.status)}
          icon={iconOf(node.status)}
          className="size-3.5 shrink-0"
        />
        <span className="shrink-0 tabular-nums">{node.identifier}</span>
        {node.priority && <PriorityIcon priority={node.priority} className="ml-auto" />}
        {node.unexplored && (
          <span className="ml-auto shrink-0 truncate">{t(($) => $.relations.graph_unexplored)}</span>
        )}
      </span>
      <span className={cn("truncate text-label", node.closed && "line-through")}>{node.title}</span>
    </AppLink>
  );
}
