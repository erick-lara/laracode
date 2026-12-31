import {
  atomCommandFailureMessage,
  isAtomCommandInterrupted,
} from "@t3tools/client-runtime/state/runtime";
import type { FlowAgent } from "@t3tools/client-runtime/workflow-graph";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { getMessages, T, useGT } from "gt-react";
import { useState } from "react";

import { useLocalStorage } from "../../../hooks/useLocalStorage";
import { randomUUID } from "../../../lib/utils";
import { useProjects } from "../../../state/entities";
import { serverEnvironment } from "../../../state/server";
import { useAtomCommand } from "../../../state/use-atom-command";
import { textDirection } from "../../../textDirection";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import { Label } from "../../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../../ui/select";
import { Textarea } from "../../ui/textarea";

const LastProjects = Schema.Record(Schema.String, Schema.String);
const NO_PROJECTS: typeof LastProjects.Type = {};

/** Asks what a flow should do and in which project, and starts it. */
export function StartFlowDialog({
  environmentId,
  workflow,
  title,
  replayReviewers,
  open,
  onOpenChange,
  onStarted,
}: {
  readonly environmentId: EnvironmentId;
  readonly workflow: string;
  readonly title: string;
  /** The reviewers on a recorded model, which cannot give a verdict. */
  readonly replayReviewers: ReadonlyArray<FlowAgent>;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onStarted: (runId: string) => void;
}) {
  const gt = useGT();
  const start = useAtomCommand(serverEnvironment.startWorkflow, { label: "workflow start" });
  // The last project a flow ran in, by server: a project id means nothing on another one.
  const [last, setLast] = useLocalStorage("t3code:flow-projects", NO_PROJECTS, LastProjects);
  const [task, setTask] = useState("");
  // One key per task written, so a start sent again after a lost answer is the same run.
  const [key, setKey] = useState(randomUUID);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const projects = useProjects()
    .filter((project) => project.environmentId === environmentId && project.archivedAt == null)
    .sort((left, right) => Number(right.pinnedAt != null) - Number(left.pinnedAt != null));
  const project =
    projects.find(({ id }) => id === picked) ??
    projects.find(({ id }) => id === last[environmentId]) ??
    projects[0];
  const ready = task.trim() !== "" && project !== undefined && !busy;

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setFailure(null);
    const result = await start({
      environmentId,
      input: { workflow, input: { task: task.trim(), project: project.id }, key },
    });
    setBusy(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        setFailure(atomCommandFailureMessage(result, await getMessages()));
      }
      return;
    }
    setLast((current) => ({ ...current, [environmentId]: project.id }));
    setTask("");
    setKey(randomUUID());
    onOpenChange(false);
    onStarted(result.value.runId);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt`Run ${{ title }}`}</DialogTitle>
            <DialogDescription>
              <T>
                The agents work in the project's folder, one flow at a time. Another flow on the
                same project waits its turn.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="flow-task">
                  <T context="noun, what a flow is asked to do">Task</T>
                </Label>
                <Textarea
                  id="flow-task"
                  rows={5}
                  value={task}
                  placeholder={gt`What should the agents do?`}
                  onChange={(event) => {
                    setTask(event.currentTarget.value);
                    setKey(randomUUID());
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="flow-project">
                  <T>Project</T>
                </Label>
                {projects.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    <T>This server has no project yet. Add one first.</T>
                  </p>
                ) : (
                  <Select value={project?.id ?? ""} onValueChange={setPicked}>
                    <SelectTrigger size="sm" id="flow-project">
                      <SelectValue dir={project ? textDirection(project.title) : undefined}>
                        {project?.title}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {projects.map((candidate) => (
                        <SelectItem key={candidate.id} value={candidate.id} label={candidate.title}>
                          <span className="block truncate" dir={textDirection(candidate.title)}>
                            {candidate.title}
                          </span>
                          <span
                            dir="ltr"
                            className="block max-w-72 truncate text-xs text-muted-foreground"
                          >
                            {candidate.workspaceRoot}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                )}
              </div>
              {replayReviewers.length === 0 ? null : (
                <p className="text-sm text-warning-foreground">
                  {gt`The run will pause at ${{ names: replayReviewers.map(({ name }) => name).join(", ") }}: Replay models play recordings and cannot approve or reject work.`}
                </p>
              )}
              {failure === null ? null : (
                <p role="alert" className="text-sm text-destructive-foreground">
                  {failure}
                </p>
              )}
            </div>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>
              <T>Cancel</T>
            </DialogClose>
            <Button type="submit" disabled={!ready}>
              {busy ? gt`Starting…` : gt({ context: "verb, start a flow" })`Run`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
