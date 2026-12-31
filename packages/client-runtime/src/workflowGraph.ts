import { ModelSelection } from "@t3tools/contracts/modelSelection";
import * as Schema from "effect/Schema";

/** One agent of a flow: a box in the drawing and an `agent` step when it runs. */
export const FlowAgent = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  model: ModelSelection,
  /** What it is there to do, put ahead of the run's task. */
  prompt: Schema.String,
  x: Schema.Number,
  y: Schema.Number,
});
export type FlowAgent = typeof FlowAgent.Type;

export const FlowGraph = Schema.Struct({
  /** The workflow's name, which its runs are kept by. It does not follow the title. */
  workflow: Schema.String,
  title: Schema.String,
  agents: Schema.Array(FlowAgent),
  /** Several links out of an agent start branches side by side; several into one wait for all. */
  links: Schema.Array(Schema.Struct({ from: Schema.String, to: Schema.String })),
  /** A reviewer (`from`) sends the work back to an earlier agent (`to`), `max` times at most. */
  corrections: Schema.Array(
    Schema.Struct({ from: Schema.String, to: Schema.String, max: Schema.Number }),
  ),
});
export type FlowGraph = typeof FlowGraph.Type;
export type FlowCorrection = FlowGraph["corrections"][number];
/** Whether two drawings hold the same, however their fields are ordered. */
export const sameFlow = Schema.toEquivalence(FlowGraph);

export const FLOW_MAX_CORRECTIONS = 5;
/** How far apart agents are placed along a branch. */
export const FLOW_AGENT_SPACING = 300;
/** How far apart branches are placed, with room for a correction's line under each. */
export const FLOW_BRANCH_SPACING = 180;

/** What keeps a graph from being saved. The client says it in the reader's language. */
export type FlowProblem =
  | { readonly kind: "no-agents" }
  | { readonly kind: "no-title" }
  | { readonly kind: "agent-without-name" }
  | { readonly kind: "same-name"; readonly name: string }
  | { readonly kind: "no-prompt"; readonly name: string }
  | { readonly kind: "loose-agents"; readonly names: ReadonlyArray<string> }
  | { readonly kind: "circle" }
  | { readonly kind: "bad-correction"; readonly name: string };

const ascii = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");

/** The workflow and file name for a title, empty when it holds nothing a file name can. */
export const flowWorkflowName = ascii;

/** An agent's step name. Letters of any script stay, since a step can be called anything. */
export const flowStepName = (agent: Pick<FlowAgent, "name">) =>
  agent.name
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");

/** The agents, each after all that lead to it, or why they cannot run yet. */
export function flowOrder(
  graph: Pick<FlowGraph, "agents" | "links">,
): { readonly agents: ReadonlyArray<FlowAgent> } | { readonly problem: FlowProblem } {
  if (graph.agents.length === 0) return { problem: { kind: "no-agents" } };
  const starts = graph.agents.filter(({ id }) => !graph.links.some(({ to }) => to === id));
  if (starts.length > 1) {
    return { problem: { kind: "loose-agents", names: starts.map((agent) => agent.name) } };
  }
  const agents: Array<FlowAgent> = [];
  const placed = new Set<string>();
  for (;;) {
    const next = graph.agents.find(
      ({ id }) =>
        !placed.has(id) && graph.links.every(({ from, to }) => to !== id || placed.has(from)),
    );
    if (next === undefined) break;
    placed.add(next.id);
    agents.push(next);
  }
  return agents.length === graph.agents.length ? { agents } : { problem: { kind: "circle" } };
}

/** The ids of every agent that ends before `id` starts. */
export function flowBefore(graph: Pick<FlowGraph, "links">, id: string): ReadonlySet<string> {
  const before = new Set<string>();
  const visit = (at: string) => {
    for (const { from, to } of graph.links) {
      if (to !== at || before.has(from)) continue;
      before.add(from);
      visit(from);
    }
  };
  visit(id);
  return before;
}

// The agent before `id` when the two only lead to each other: a correction can go back over that.
const onlyBefore = (graph: Pick<FlowGraph, "links">, id: string): string | undefined => {
  const into = graph.links.filter(({ to }) => to === id);
  const from = into.length === 1 ? into[0]!.from : undefined;
  return graph.links.filter((link) => link.from === from).length === 1 ? from : undefined;
};

/** The ids a correction runs again, from its target to its reviewer; null when it leaves its branch. */
export function flowLoop(
  graph: Pick<FlowGraph, "links">,
  { from, to }: Pick<FlowCorrection, "from" | "to">,
): ReadonlyArray<string> | null {
  const loop = [from];
  while (loop[0] !== to) {
    const before = onlyBefore(graph, loop[0]!);
    if (before === undefined || loop.includes(before)) return null;
    loop.unshift(before);
  }
  return loop.length > 1 ? loop : null;
}

/** The ids `id` can send work back to, nearest first: those of its branch no other loop holds. */
export function flowCorrectionTargets(graph: FlowGraph, id: string): ReadonlyArray<string> {
  const taken = new Set(
    graph.corrections.flatMap((other) => (other.from === id ? [] : (flowLoop(graph, other) ?? []))),
  );
  const targets: Array<string> = [];
  for (
    let at = taken.has(id) ? undefined : onlyBefore(graph, id);
    at !== undefined && at !== id && !taken.has(at) && !targets.includes(at);
    at = onlyBefore(graph, at)
  ) {
    targets.push(at);
  }
  return targets;
}

/** Everything that keeps the graph from being saved. */
export function flowProblems(graph: FlowGraph): ReadonlyArray<FlowProblem> {
  const problems: Array<FlowProblem> = [];
  if (graph.title.trim() === "") problems.push({ kind: "no-title" });
  const names = new Set<string>();
  for (const agent of graph.agents) {
    const step = flowStepName(agent);
    if (step === "") problems.push({ kind: "agent-without-name" });
    else if (names.has(step)) problems.push({ kind: "same-name", name: agent.name });
    names.add(step);
    if (agent.prompt.trim() === "") problems.push({ kind: "no-prompt", name: agent.name });
  }
  const order = flowOrder(graph);
  if ("problem" in order) return [...problems, order.problem];
  for (const { from, to, max } of graph.corrections) {
    const inRange = Number.isInteger(max) && max >= 1 && max <= FLOW_MAX_CORRECTIONS;
    if (inRange && flowCorrectionTargets(graph, from).includes(to)) continue;
    const name = graph.agents.find((agent) => agent.id === from)?.name ?? "";
    problems.push({ kind: "bad-correction", name });
  }
  return problems;
}

/** The graph with `agent` put after another one, on a branch of its own if that leads on already. */
export function withFlowAgent(
  graph: FlowGraph,
  agent: Omit<FlowAgent, "x" | "y">,
  after: string | null,
): FlowGraph {
  const order = flowOrder(graph);
  const last =
    graph.agents.find(({ id }) => id === after) ??
    ("agents" in order ? order.agents : graph.agents).at(-1);
  const x = last === undefined ? 0 : last.x + FLOW_AGENT_SPACING;
  let y = last?.y ?? 0;
  const covered = () =>
    graph.agents.some(
      (other) =>
        Math.abs(other.x - x) < FLOW_AGENT_SPACING && Math.abs(other.y - y) < FLOW_BRANCH_SPACING,
    );
  // The agent it follows is a full step to the left, so it never counts as in the way.
  while (covered()) y += FLOW_BRANCH_SPACING;
  return {
    ...graph,
    agents: [...graph.agents, { ...agent, x, y }],
    links: last === undefined ? graph.links : [...graph.links, { from: last.id, to: agent.id }],
  };
}

/** The graph without an agent, those before it leading to those after it. */
export function withoutFlowAgent(graph: FlowGraph, id: string): FlowGraph {
  const before = graph.links.filter((link) => link.to === id);
  const after = graph.links.filter((link) => link.from === id);
  const rest: FlowGraph = {
    ...graph,
    agents: graph.agents.filter((agent) => agent.id !== id),
    links: graph.links.filter((link) => link.from !== id && link.to !== id),
    corrections: graph.corrections.filter(({ from, to }) => from !== id && to !== id),
  };
  return before
    .flatMap(({ from }) => after.map(({ to }) => ({ from, to })))
    .reduce<FlowGraph>((joined, { from, to }) => withFlowLink(joined, from, to), rest);
}

/** Whether a link from one agent to the other adds something and closes no circle. */
export const canLinkFlow = (graph: FlowGraph, from: string, to: string) =>
  from !== to &&
  !graph.links.some((link) => link.from === from && link.to === to) &&
  !flowBefore(graph, from).has(to);

/** The graph with a link drawn, or as it was when it cannot have that one. */
export function withFlowLink(graph: FlowGraph, from: string, to: string): FlowGraph {
  return canLinkFlow(graph, from, to) ? { ...graph, links: [...graph.links, { from, to }] } : graph;
}
