import {
  FLOW_AGENT_SPACING,
  type FlowGraph,
  flowWorkflowName,
} from "@t3tools/client-runtime/workflow-graph";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";

import { useFlowModels } from "./useFlowModels";

/** Makes the flow a new one starts as, under a file name not taken. Null with no model to give it. */
export function useNewFlow(environmentId: EnvironmentId) {
  const gt = useGT();
  const { defaultModel: model } = useFlowModels(environmentId);
  if (model === null) return null;
  return (taken: ReadonlyArray<string>): { readonly file: string; readonly graph: FlowGraph } => {
    const title = gt`New flow`;
    const stem = flowWorkflowName(title) || "flow";
    const names = new Set(taken.map((name) => name.toLowerCase()));
    let workflow = stem;
    for (let n = 2; names.has(`${workflow}.ts`); n++) workflow = `${stem}-${n}`;
    const agents = [
      {
        name: gt({ context: "verb, the name of an agent that plans" })`Plan`,
        prompt: gt`Read the project and write a short, concrete implementation plan: the files involved, the steps in order and how to verify them. Do not change any file.`,
      },
      {
        name: gt({ context: "verb, the name of an agent that implements" })`Implement`,
        prompt: gt`Implement the plan, run the tests and say what changed. Do not commit or push.`,
      },
      {
        name: gt({ context: "verb, the name of an agent that reviews" })`Review`,
        prompt: gt`Review the uncommitted changes against the task and the plan. Point out only real problems, with file and line. Do not change any file.`,
      },
    ].map((agent, index) => ({
      ...agent,
      id: `agent-${index + 1}`,
      model,
      x: index * FLOW_AGENT_SPACING,
      y: 0,
    }));
    return {
      file: `${workflow}.ts`,
      graph: {
        workflow,
        title,
        agents,
        links: [
          { from: "agent-1", to: "agent-2" },
          { from: "agent-2", to: "agent-3" },
        ],
        corrections: [{ from: "agent-3", to: "agent-2", max: 2 }],
      },
    };
  };
}
