import type {
  WorkflowDefinitionFile,
  WorkflowRun,
  WorkflowStep,
} from "@t3tools/contracts/workflow";

import { type FlowGraph, flowLoop, flowOrder, flowStepName } from "./workflowGraph.ts";
import { FLOW_ROUND_MARK, readFlowFile } from "./workflowGraphFile.ts";

export type FlowAgentStatus = "waiting" | "running" | "done" | "failed" | "skipped" | "cancelled";

export interface FlowAgentRun {
  readonly status: FlowAgentStatus;
  /** How many times it was sent back to work after its first turn. */
  readonly corrections: number;
  /** What the reviewer last decided; null for an agent that does not review or has not yet. */
  readonly approved: boolean | null;
  /** Its thread, once it has one. Every round goes on in the same one. */
  readonly thread: { readonly threadId: string; readonly environmentId: string | null } | null;
}

/** The drawing a run follows: its own version's, or null when no file here drew it. */
export function flowGraphOfRun(
  files: ReadonlyArray<Pick<WorkflowDefinitionFile, "source">>,
  run: Pick<WorkflowRun, "workflow" | "version">,
): FlowGraph | null {
  for (const { source } of files) {
    const drawn = readFlowFile(source)?.drawings.find(
      ({ version, graph }) => version === run.version && graph.workflow === run.workflow,
    );
    if (drawn !== undefined) return drawn.graph;
  }
  return null;
}

/** Where each agent of the graph stands in a run, by agent id. */
export function flowAgentRuns(
  graph: FlowGraph,
  run: Pick<WorkflowRun, "endedAt">,
  steps: ReadonlyArray<WorkflowStep>,
): ReadonlyMap<string, FlowAgentRun> {
  const ended = run.endedAt !== null;
  const taken = new Map(
    graph.agents.map((agent) => {
      const name = flowStepName(agent);
      return [
        agent.id,
        steps.filter(
          (step) =>
            step.kind === "agent" &&
            (step.name === name || step.name.startsWith(name + FLOW_ROUND_MARK)),
        ),
      ];
    }),
  );
  const order = flowOrder(graph);
  const agents = "agents" in order ? order.agents : graph.agents;
  // The first agent of a loop opens each round, so one behind it has its turn still to come.
  const rounds = new Map(
    graph.corrections.flatMap((correction) =>
      (flowLoop(graph, correction) ?? []).map((id) => [id, taken.get(correction.to)?.length ?? 0]),
    ),
  );

  return new Map(
    agents.map((agent) => {
      const own = taken.get(agent.id) ?? [];
      const last = own.at(-1);
      const behind = own.length < (rounds.get(agent.id) ?? 0);
      const status: FlowAgentStatus =
        last === undefined
          ? ended
            ? "skipped"
            : "waiting"
          : last.status === "failed"
            ? "failed"
            : last.status === "running"
              ? ended
                ? "cancelled"
                : "running"
              : behind && !ended
                ? "waiting"
                : "done";
      const thread = own.findLast((step) => step.threadId !== null);
      const verdict = own.findLast((step) => step.status === "completed")?.result;
      const approved =
        graph.corrections.some(({ from }) => from === agent.id) &&
        typeof verdict === "object" &&
        verdict !== null &&
        "approved" in verdict &&
        typeof verdict.approved === "boolean"
          ? verdict.approved
          : null;
      return [
        agent.id,
        {
          status,
          corrections: Math.max(0, own.length - 1),
          approved,
          thread:
            thread === undefined || thread.threadId === null
              ? null
              : { threadId: thread.threadId, environmentId: thread.environmentId },
        },
      ];
    }),
  );
}
