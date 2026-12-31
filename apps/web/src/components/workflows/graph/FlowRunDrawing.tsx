import { FLOW_BRANCH_SPACING } from "@t3tools/client-runtime/workflow-graph";
import { flowAgentRuns, flowGraphOfRun } from "@t3tools/client-runtime/workflow-graph-run";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { WorkflowRun, WorkflowStep } from "@t3tools/contracts/workflow";
import { useGT } from "gt-react";
import { lazy, Suspense } from "react";

import { cn } from "../../../lib/utils";
import { useEnvironmentQuery } from "../../../state/query";
import { serverEnvironment } from "../../../state/server";
import type { WorkflowThreadTarget } from "../WorkflowRunFeed";
import { useFlowModels } from "./useFlowModels";

// The graph library loads only with a flow to draw.
const FlowCanvas = lazy(() => import("./FlowCanvas"));

/** A run of a drawn flow, as the drawing it follows. Nothing for a workflow written as code. */
export function FlowRunDrawing({
  environmentId,
  run,
  steps,
  openThread,
  onOpenThread,
}: {
  readonly environmentId: EnvironmentId;
  readonly run: WorkflowRun;
  readonly steps: ReadonlyArray<WorkflowStep>;
  readonly openThread: string | null;
  readonly onOpenThread: (thread: WorkflowThreadTarget) => void;
}) {
  const gt = useGT();
  const models = useFlowModels(environmentId);
  const definitions = useEnvironmentQuery(
    serverEnvironment.workflowDefinition({ environmentId, input: {} }),
  );
  const graph = flowGraphOfRun(definitions.data?.files ?? [], run);
  if (graph === null) return null;
  const rows = graph.agents.map(({ y }) => y);
  const branched = Math.max(...rows) - Math.min(...rows) >= FLOW_BRANCH_SPACING / 2;
  return (
    <section
      aria-label={gt`Flow`}
      className={cn(
        "mt-4 shrink-0 overflow-hidden rounded-lg border bg-background",
        branched ? "h-96" : "h-60",
      )}
    >
      <Suspense fallback={null}>
        <FlowCanvas
          graph={graph}
          labelOf={models.labelOf}
          isMissing={models.isMissing}
          runs={flowAgentRuns(graph, run, steps)}
          openThread={openThread}
          onOpenThread={onOpenThread}
        />
      </Suspense>
    </section>
  );
}
