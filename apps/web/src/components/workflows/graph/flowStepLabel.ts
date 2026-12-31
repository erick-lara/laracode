import { FLOW_POOL } from "@t3tools/client-runtime/workflow-graph-file";
import { msg } from "gt-react";

import type { MessageResolver } from "../../../i18n/messages";

/** A step's name as people read it: the one a flow waits for its project in is no agent of theirs. */
export const flowStepLabel = (name: string, resolve: MessageResolver) =>
  name.startsWith(`@pool:${FLOW_POOL}`)
    ? resolve(
        msg({
          context: "a workflow step that waits until no other flow uses the project",
        })`Wait for the project`,
      )
    : name;
