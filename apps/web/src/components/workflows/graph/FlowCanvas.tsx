import "@xyflow/react/dist/base.css";

import {
  canLinkFlow,
  type FlowAgent,
  type FlowGraph,
  withFlowLink,
  withoutFlowAgent,
} from "@t3tools/client-runtime/workflow-graph";
import type { FlowAgentRun } from "@t3tools/client-runtime/workflow-graph-run";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import {
  Background,
  BaseEdge,
  Controls,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  useReactFlow,
  useViewportStore,
} from "@xyflow/react";
import { part, plural, useGT } from "gt-react";
import { type CSSProperties, useEffect, useState } from "react";

import { cn } from "../../../lib/utils";

const WIDTH = 220;
const HEIGHT = 104;
const LOOP_DROP = 52;
const FIT = { padding: "6%" as const, maxZoom: 1 };

type AgentNode = Node<
  {
    readonly agent: FlowAgent;
    readonly run: FlowAgentRun | null;
    readonly model: string;
    readonly missing: boolean;
    readonly editable: boolean;
    /** Its thread shows beside the drawing. */
    readonly open: boolean;
    readonly onOpen: (() => void) | null;
  },
  "agent"
>;
type LoopEdge = Edge<
  {
    readonly max: number;
    readonly fromX: number;
    readonly fromY: number;
    readonly toX: number;
    readonly toY: number;
  },
  "loop"
>;

const EDGE_COLOR = "var(--muted-foreground)";
// The library reads its colours from these.
const COLORS = {
  "--xy-attribution-background-color": "transparent",
  "--xy-background-color": "transparent",
  "--xy-background-pattern-color": "var(--border)",
  "--xy-connectionline-stroke": "var(--ring)",
  "--xy-edge-stroke": EDGE_COLOR,
  "--xy-edge-stroke-selected": "var(--ring)",
} as CSSProperties;
const TONE: Record<FlowAgentRun["status"], string> = {
  waiting: "border-dashed",
  running: "border-info ring-2 ring-info/25",
  done: "border-success/60",
  failed: "border-destructive ring-2 ring-destructive/20",
  skipped: "border-dashed opacity-60",
  cancelled: "border-dashed opacity-60",
};
const DOT: Record<FlowAgentRun["status"], string> = {
  waiting: "bg-muted-foreground/40",
  running: "bg-info",
  done: "bg-success",
  failed: "bg-destructive",
  skipped: "bg-muted-foreground/40",
  cancelled: "bg-muted-foreground/40",
};

function RunLine({ run }: { readonly run: FlowAgentRun }) {
  const gt = useGT();
  const word = {
    waiting: gt({ context: "an agent whose turn has not come" })`Waiting`,
    running: gt({ context: "an agent at work" })`Running`,
    done: gt({ context: "an agent that finished" })`Done`,
    failed: gt({ context: "an agent that failed" })`Failed`,
    skipped: gt({ context: "an agent the run ended without" })`Did not run`,
    cancelled: gt({ context: "an agent stopped at work" })`Stopped`,
  }[run.status];
  const verdict =
    run.status !== "done" || run.approved === null
      ? null
      : run.approved
        ? gt({ context: "what a reviewing agent decided" })`Approved`
        : gt({ context: "what a reviewing agent decided" })`Asked for corrections`;
  return (
    <span className="mt-auto flex min-w-0 items-center gap-1.5 text-xs">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[run.status])} />
      <span className="truncate">
        {[
          verdict ?? word,
          run.corrections === 0
            ? null
            : gt`${plural(
                { count: run.corrections },
                {
                  one: part`${{ count: run.corrections }} correction`,
                  other: part`${{ count: run.corrections }} corrections`,
                },
              )}`,
        ]
          .filter((piece) => piece !== null)
          .join(" · ")}
      </span>
    </span>
  );
}

function AgentBox({ data, selected }: NodeProps<AgentNode>) {
  const gt = useGT();
  const { agent, run, model, missing, editable, open, onOpen } = data;
  const name = agent.name.trim() || gt`Unnamed agent`;
  const className = cn(
    "flex size-full flex-col gap-0.5 rounded-lg border bg-card px-3 py-2 text-start text-card-foreground shadow-xs/5",
    run === null ? null : TONE[run.status],
    (selected || open) && "border-ring ring-2 ring-ring/40",
  );
  const body = (
    <>
      <span dir="auto" className="truncate text-sm font-medium">
        {name}
      </span>
      <span className="truncate text-xs text-muted-foreground">{model}</span>
      {run !== null ? (
        <RunLine run={run} />
      ) : missing ? (
        <span className="mt-auto truncate text-xs text-warning-foreground">
          {gt`Not available on this server`}
        </span>
      ) : (
        <span dir="auto" className="mt-1 line-clamp-2 text-xs text-muted-foreground/80">
          {agent.prompt.trim() || gt`No role written yet.`}
        </span>
      )}
    </>
  );
  const handle = editable
    ? "size-3! rounded-full! border-2! border-background! bg-muted-foreground!"
    : "opacity-0!";
  return (
    <>
      <Handle type="target" position={Position.Left} className={handle} isConnectable={editable} />
      {editable ? (
        <div className={className}>{body}</div>
      ) : (
        <button
          type="button"
          disabled={onOpen === null}
          aria-pressed={open}
          onClick={onOpen ?? undefined}
          className={cn(
            className,
            "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring enabled:cursor-pointer enabled:hover:bg-accent/50",
          )}
        >
          {body}
        </button>
      )}
      <Handle type="source" position={Position.Right} className={handle} isConnectable={editable} />
    </>
  );
}

/** The way back from a reviewer, drawn under its branch. */
function LoopLine({ id, data, markerEnd, selected }: EdgeProps<LoopEdge>) {
  const gt = useGT();
  if (data === undefined) return null;
  const { fromX, fromY, toX, toY, max } = data;
  const low = Math.max(fromY, toY) + LOOP_DROP;
  return (
    <>
      <BaseEdge
        id={id}
        path={`M${fromX},${fromY} V${low} H${toX} V${toY}`}
        {...(markerEnd === undefined ? {} : { markerEnd })}
        style={{ strokeDasharray: "5 4", strokeWidth: selected ? 2 : 1.5 }}
      />
      <EdgeLabelRenderer>
        <span
          className="absolute rounded-md border bg-background px-1.5 py-0.5 text-xs text-muted-foreground"
          style={{
            transform: `translate(-50%, -50%) translate(${(fromX + toX) / 2}px, ${low}px)`,
          }}
        >
          {gt`${plural(
            { count: max },
            {
              one: part`up to ${{ count: max }} correction`,
              other: part`up to ${{ count: max }} corrections`,
            },
          )}`}
        </span>
      </EdgeLabelRenderer>
    </>
  );
}

const nodeTypes = { agent: AgentBox };
const edgeTypes = { loop: LoopLine };

/** Brings the whole flow into view. Keyed by what should: an agent added, or a panel beside it. */
function KeepInView() {
  const { fitView } = useReactFlow();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the viewport lives inside the graph library and moves only through its own method
  useEffect(() => {
    const frame = requestAnimationFrame(() => void fitView(FIT));
    return () => cancelAnimationFrame(frame);
  }, [fitView]);
  return null;
}

function WatchedSize({ count }: { readonly count: number }) {
  const width = useViewportStore((state) => state.width);
  return <KeepInView key={`${count}:${width}`} />;
}

const linkId = (link: { readonly from: string; readonly to: string }) =>
  JSON.stringify([link.from, link.to]);
const loopId = (reviewer: string) => `loop:${reviewer}`;

interface Editing {
  readonly selected: string | null;
  readonly onSelect: (id: string | null) => void;
  readonly onChange: (change: (graph: FlowGraph) => FlowGraph) => void;
}

/** A flow drawn as linked boxes: to edit, or to watch a run go along it. */
export default function FlowCanvas({
  graph,
  labelOf,
  isMissing,
  editing,
  runs,
  openThread,
  onOpenThread,
}: {
  readonly graph: FlowGraph;
  readonly labelOf: (model: ModelSelection) => string;
  readonly isMissing: (model: ModelSelection) => boolean;
  readonly editing?: Editing;
  readonly runs?: ReadonlyMap<string, FlowAgentRun>;
  /** The thread open beside the drawing. */
  readonly openThread?: string | null;
  readonly onOpenThread?: (thread: NonNullable<FlowAgentRun["thread"]>) => void;
}) {
  const gt = useGT();
  const [pickedEdge, setPickedEdge] = useState<string | null>(null);
  const editable = editing !== undefined;

  const nodes = graph.agents.map((agent): AgentNode => {
    const run = runs?.get(agent.id) ?? null;
    const thread = run?.thread ?? null;
    return {
      id: agent.id,
      type: "agent",
      position: { x: agent.x, y: agent.y },
      width: WIDTH,
      height: HEIGHT,
      // Without it the library takes the box as unmeasured and never fits the view.
      measured: { width: WIDTH, height: HEIGHT },
      // Given rather than measured, so links are drawn with the first frame.
      handles: [
        { type: "target", position: Position.Left, x: 0, y: HEIGHT / 2 },
        { type: "source", position: Position.Right, x: WIDTH, y: HEIGHT / 2 },
      ],
      selected: editing?.selected === agent.id,
      ariaLabel: agent.name,
      data: {
        agent,
        run,
        model: labelOf(agent.model),
        missing: isMissing(agent.model),
        editable,
        open: thread !== null && thread.threadId === openThread,
        onOpen: thread === null || onOpenThread === undefined ? null : () => onOpenThread(thread),
      },
    };
  });
  const markerEnd = { type: MarkerType.ArrowClosed, color: EDGE_COLOR };
  const linkLabel = (link: { readonly from: string; readonly to: string }) => {
    const nameOf = (id: string) => graph.agents.find((agent) => agent.id === id)?.name ?? "";
    return gt`Link from ${{ from: nameOf(link.from) }} to ${{ to: nameOf(link.to) }}`;
  };
  const edges: Array<Edge> = graph.links.map((link) => ({
    id: linkId(link),
    source: link.from,
    target: link.to,
    ariaLabel: linkLabel(link),
    selected: pickedEdge === linkId(link),
    markerEnd,
  }));
  for (const correction of graph.corrections) {
    const reviewer = graph.agents.find((agent) => agent.id === correction.from);
    const target = graph.agents.find((agent) => agent.id === correction.to);
    if (reviewer === undefined || target === undefined) continue;
    const id = loopId(correction.from);
    edges.push({
      id,
      type: "loop",
      ariaLabel: linkLabel(correction),
      source: correction.from,
      target: correction.to,
      data: {
        max: correction.max,
        fromX: reviewer.x + WIDTH / 2,
        fromY: reviewer.y + HEIGHT,
        toX: target.x + WIDTH / 2,
        toY: target.y + HEIGHT,
      },
      selected: pickedEdge === id,
      markerEnd,
    });
  }

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      style={COLORS}
      nodesDraggable={editable}
      // Selecting opens the panel and fits the drawing again, which must not happen mid-drag.
      selectNodesOnDrag={false}
      nodesConnectable={editable}
      nodesFocusable={editable}
      edgesFocusable={editable}
      elementsSelectable={editable}
      // Watched inside a page that scrolls, the wheel stays the page's.
      preventScrolling={editable}
      zoomOnScroll={editable}
      deleteKeyCode={editable ? ["Delete", "Backspace"] : null}
      minZoom={0.3}
      maxZoom={1.5}
      fitView
      fitViewOptions={FIT}
      ariaLabelConfig={{
        "node.a11yDescription.default": gt`Press Enter to select an agent, the arrow keys to move it and Delete to remove it.`,
        "node.a11yDescription.keyboardDisabled": gt`Press Enter to select an agent.`,
        "edge.a11yDescription.default": gt`Press Enter to select a link and Delete to remove it.`,
        "controls.ariaLabel": gt`Drawing controls`,
        "controls.zoomIn.ariaLabel": gt`Zoom in`,
        "controls.zoomOut.ariaLabel": gt`Zoom out`,
        "controls.fitView.ariaLabel": gt`Show the whole flow`,
      }}
      {...(editing === undefined
        ? {}
        : {
            onNodesChange: (changes) => {
              for (const change of changes) {
                if (change.type === "select" && change.selected) {
                  setPickedEdge(null);
                  editing.onSelect(change.id);
                }
                if (change.type === "position" && change.position !== undefined) {
                  const { id, position } = change;
                  editing.onChange((current) => ({
                    ...current,
                    agents: current.agents.map((agent) =>
                      agent.id === id
                        ? { ...agent, x: Math.round(position.x), y: Math.round(position.y) }
                        : agent,
                    ),
                  }));
                }
              }
            },
            onEdgesChange: (changes) => {
              for (const change of changes) {
                if (change.type !== "select" || !change.selected) continue;
                // One thing is selected at a time, so Delete never takes an agent and a link.
                setPickedEdge(change.id);
                editing.onSelect(null);
              }
            },
            onPaneClick: () => {
              setPickedEdge(null);
              editing.onSelect(null);
            },
            onConnect: ({ source, target }) =>
              editing.onChange((current) => withFlowLink(current, source, target)),
            isValidConnection: ({ source, target }) => canLinkFlow(graph, source, target),
            // The graph is changed here, not by the library, which would drop an agent's links
            // before its neighbours can be joined.
            onBeforeDelete: async ({ nodes: agents, edges: links }) => {
              editing.onChange((current) =>
                agents.length > 0
                  ? agents.reduce((left, { id }) => withoutFlowAgent(left, id), current)
                  : {
                      ...current,
                      links: current.links.filter(
                        (link) => !links.some(({ id }) => id === linkId(link)),
                      ),
                      corrections: current.corrections.filter(
                        ({ from }) => !links.some(({ id }) => id === loopId(from)),
                      ),
                    },
              );
              setPickedEdge(null);
              editing.onSelect(null);
              return false;
            },
          })}
    >
      <Background gap={24} />
      {editable ? <Controls showInteractive={false} fitViewOptions={FIT} /> : null}
      <WatchedSize count={graph.agents.length} />
    </ReactFlow>
  );
}
