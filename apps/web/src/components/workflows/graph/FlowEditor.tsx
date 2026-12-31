import { useAtomValue } from "@effect/atom-react";
import {
  atomCommandFailureMessage,
  isAtomCommandInterrupted,
} from "@t3tools/client-runtime/state/runtime";
import {
  type FlowGraph,
  type FlowProblem,
  flowProblems,
  sameFlow,
  withFlowAgent,
} from "@t3tools/client-runtime/workflow-graph";
import { readFlowFile, writeFlowFile } from "@t3tools/client-runtime/workflow-graph-file";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { WorkflowDefinitionProblem } from "@t3tools/contracts/workflow";
import { useBlocker } from "@tanstack/react-router";
import { getMessages, T, useGT } from "gt-react";
import { PlayIcon, PlusIcon } from "lucide-react";
import { type KeyboardEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { requestConfirmDialog } from "../../../confirmDialog";
import { isMacPlatform, randomUUID } from "../../../lib/utils";
import { serverEnvironment } from "../../../state/server";
import { useAtomCommand } from "../../../state/use-atom-command";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { diskChange, isSaveChord } from "../WorkflowDefinitionEditor.logic";
import { FlowAgentPanel } from "./FlowAgentPanel";
import FlowCanvas from "./FlowCanvas";
import { StartFlowDialog } from "./StartFlowDialog";
import { useFlowModels } from "./useFlowModels";

function useProblemText() {
  const gt = useGT();
  return (problem: FlowProblem): string => {
    switch (problem.kind) {
      case "no-agents":
        return gt`Add at least one agent.`;
      case "no-title":
        return gt`Give the flow a name.`;
      case "agent-without-name":
        return gt`One agent has no name.`;
      case "same-name":
        return gt`More than one agent is called ${{ name: problem.name }}.`;
      case "no-prompt":
        return gt`Write the role of ${{ name: problem.name }}.`;
      case "loose-agents":
        return gt`Only one agent can start the flow. Nothing leads to: ${{ names: problem.names.join(", ") }}.`;
      case "circle":
        return gt`The links go round in a circle. Remove one of them.`;
      case "bad-correction":
        return gt`${{ name: problem.name }} can only send work back along its own branch, to an agent no other reviewer sends work to.`;
    }
  };
}

/** A flow's drawing, its agents' settings, and its way to a run. Saving writes the file it runs from. */
export function FlowEditor({
  environmentId,
  name,
  source,
  initial,
  onDisk,
  offline,
  onDraft,
  onDelete,
  onClose,
  onStarted,
  actions,
}: {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  /** The file on disk; empty for a flow not saved yet. */
  readonly source: string;
  readonly initial: FlowGraph;
  readonly onDisk: ReadonlyArray<WorkflowDefinitionProblem>;
  readonly offline: boolean;
  /** Whether it holds changes of the person's own, so its owner keeps it open over a file edited by hand. */
  readonly onDraft: (dirty: boolean) => void;
  readonly onDelete?: (() => Promise<boolean>) | undefined;
  readonly onClose: () => void;
  readonly onStarted: (runId: string) => void;
  readonly actions: HTMLElement | null;
}) {
  const gt = useGT();
  const problemText = useProblemText();
  const models = useFlowModels(environmentId);
  const canSave = useAtomValue(
    serverEnvironment.saveWorkflowDefinition.permissionAtom(environmentId),
  );
  const canStart = useAtomValue(serverEnvironment.startWorkflow.permissionAtom(environmentId));
  const save = useAtomCommand(serverEnvironment.saveWorkflowDefinition, {
    label: "workflow definition save",
  });
  const [graph, setGraph] = useState(initial);
  // The file the drawing started from, and the last one seen, so a change on disk that is not
  // this editor's own save is told apart.
  const [baseline, setBaseline] = useState(source);
  const [seen, setSeen] = useState(source);
  const [stale, setStale] = useState(false);
  const [savingText, setSavingText] = useState<string | null>(null);
  const [problems, setProblems] = useState<ReadonlyArray<WorkflowDefinitionProblem>>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const released = useRef(false);

  const saved = readFlowFile(baseline);
  const dirty = saved === null || !sameFlow(saved.graph, graph);
  const saving = savingText !== null;
  const wrong = flowProblems(graph);
  const readOnly = !canSave || deleting;

  const change = (update: (graph: FlowGraph) => FlowGraph) => {
    if (readOnly) return;
    setGraph(update);
    onDraft(true);
  };
  const adopt = () => {
    const next = readFlowFile(source);
    onDraft(false);
    setBaseline(source);
    setStale(false);
    setProblems([]);
    // Edited by hand, the file has no drawing any more: its owner shows the code instead.
    if (next !== null) setGraph(next.graph);
  };
  if (source !== seen) {
    setSeen(source);
    const now = diskChange({ source, baseline, dirty, saving: savingText });
    if (now === "stale") setStale(true);
    else if (now === "settle") setStale(false);
    else if (now === "follow") {
      const next = readFlowFile(source);
      setBaseline(source);
      if (next !== null) setGraph(next.graph);
    }
  }

  const saveNow = async () => {
    // A file changed on disk may be someone's work by hand, which a save never writes over.
    if (!dirty || saving || offline || readOnly || stale || wrong.length > 0) return;
    setProblems([]);
    let refused: ReadonlyArray<WorkflowDefinitionProblem> = [];
    let tried: string | null = null;
    // First without the older versions; the server refuses that while runs of them go on.
    for (const keepOlder of [false, true]) {
      const { source: text } = writeFlowFile(saved, graph, { keepOlder });
      if (text === tried) break;
      tried = text;
      setSavingText(text);
      const result = await save({ environmentId, input: { name, source: text } });
      if (result._tag === "Failure") {
        refused = isAtomCommandInterrupted(result)
          ? []
          : [{ message: atomCommandFailureMessage(result, await getMessages()) }];
        break;
      }
      refused = result.value.problems;
      if (result.value.changed) {
        setBaseline(text);
        onDraft(false);
        break;
      }
    }
    setSavingText(null);
    setProblems(refused);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (!isSaveChord(event, isMacPlatform(navigator.platform))) return;
    event.preventDefault();
    if (!event.repeat) void saveNow();
  };
  const deleteNow = async () => {
    if (onDelete === undefined || deleting || saving) return;
    setDeleting(true);
    const gone = await onDelete();
    setDeleting(false);
    if (!gone) return;
    released.current = true;
    onClose();
  };
  const agent = graph.agents.find(({ id }) => id === selected);
  const addAgent = () => {
    const model = (agent ?? graph.agents.at(-1))?.model ?? models.defaultModel;
    if (model === null) return;
    const id = randomUUID();
    const agentName = gt`Agent ${{ number: graph.agents.length + 1 }}`;
    change((current) =>
      withFlowAgent(current, { id, name: agentName, model, prompt: "" }, selected),
    );
    setSelected(id);
  };
  useBlocker({
    shouldBlockFn: async () =>
      dirty &&
      !released.current &&
      !(await (requestConfirmDialog(gt`Leave without saving? Your changes to this flow are lost.`, {
        variant: "destructive",
      }) ?? Promise.resolve(false))),
    enableBeforeUnload: () => dirty && !released.current,
  });

  const status = offline
    ? gt`Not connected`
    : !canSave
      ? gt`Read-only`
      : saving
        ? gt`Saving…`
        : dirty
          ? gt`Unsaved changes`
          : gt({ context: "a flow with nothing left to save" })`Saved`;
  const told = problems.length > 0 ? problems : onDisk;

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      {actions === null
        ? null
        : createPortal(
            <>
              <span className="shrink-0 text-xs text-muted-foreground" role="status">
                {status}
              </span>
              {canSave && onDelete !== undefined ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={saving || deleting || offline}
                  onClick={() => void deleteNow()}
                >
                  <T context="verb, delete the workflow file">Delete</T>
                </Button>
              ) : null}
              {canSave ? (
                <Button
                  size="sm"
                  variant={dirty ? "default" : "outline"}
                  disabled={!dirty || saving || deleting || offline || stale || wrong.length > 0}
                  onClick={() => void saveNow()}
                >
                  <T context="verb, save the workflow file">Save</T>
                </Button>
              ) : null}
              <Button
                size="sm"
                variant={dirty ? "outline" : "default"}
                disabled={dirty || !canStart || offline || onDisk.length > 0}
                onClick={() => setStarting(true)}
              >
                <PlayIcon />
                <T context="verb, start a flow">Run</T>
              </Button>
            </>,
            actions,
          )}
      {stale ? (
        <div role="status" className="flex shrink-0 items-center gap-3 border-b px-4 py-2 text-xs">
          <span className="min-w-0 flex-1 text-muted-foreground">
            <T>The file changed on disk while you were editing, so this drawing cannot be saved.</T>
          </span>
          <Button size="xs" variant="outline" disabled={saving} onClick={adopt}>
            <T>Load the file and drop my changes</T>
          </Button>
        </div>
      ) : null}
      {told.length === 0 ? null : (
        <div role="alert" className="shrink-0 border-b bg-destructive/4 px-4 py-2 text-xs">
          <p className="font-medium text-destructive-foreground">
            {problems.length > 0 ? gt`Could not save` : gt`The saved flow does not run.`}
          </p>
          <ul className="mt-1 max-h-32 space-y-1 overflow-auto text-muted-foreground">
            {told.map((problem) => (
              <li key={problem.message} className="whitespace-pre-wrap">
                {problem.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2">
            <Input
              size="sm"
              dir="auto"
              className="max-w-sm"
              aria-label={gt`Flow name`}
              disabled={readOnly}
              value={graph.title}
              onChange={(event) => {
                const title = event.target.value;
                change((current) => ({ ...current, title }));
              }}
            />
            {canSave ? (
              <Button
                size="sm"
                variant="outline"
                disabled={deleting || (graph.agents.length === 0 && models.defaultModel === null)}
                onClick={addAgent}
              >
                <PlusIcon />
                <T>Add agent</T>
              </Button>
            ) : null}
          </div>
          <div className="relative min-h-0 flex-1">
            <FlowCanvas
              graph={graph}
              labelOf={models.labelOf}
              isMissing={models.isMissing}
              editing={{ selected, onSelect: setSelected, onChange: change }}
            />
          </div>
          {wrong.length === 0 ? null : (
            <ul
              aria-label={gt`Before saving`}
              className="max-h-28 shrink-0 space-y-0.5 overflow-auto border-t px-4 py-2 text-xs text-warning-foreground"
            >
              {[...new Set(wrong.map(problemText))].map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          )}
        </div>
        {agent === undefined ? null : (
          <FlowAgentPanel
            key={agent.id}
            environmentId={environmentId}
            graph={graph}
            agent={agent}
            models={models}
            disabled={readOnly}
            onChange={change}
            onClose={() => setSelected(null)}
          />
        )}
      </div>
      <StartFlowDialog
        environmentId={environmentId}
        workflow={graph.workflow}
        title={graph.title}
        replayReviewers={graph.agents.filter(
          ({ id, model }) =>
            graph.corrections.some(({ from }) => from === id) && model.instanceId === "devReplay",
        )}
        open={starting}
        onOpenChange={setStarting}
        onStarted={onStarted}
      />
    </div>
  );
}
