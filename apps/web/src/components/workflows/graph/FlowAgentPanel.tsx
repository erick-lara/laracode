import {
  FLOW_MAX_CORRECTIONS,
  type FlowAgent,
  type FlowCorrection,
  type FlowGraph,
  flowCorrectionTargets,
  withoutFlowAgent,
} from "@t3tools/client-runtime/workflow-graph";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { createModelSelection } from "@t3tools/shared/model";
import { T, useGT } from "gt-react";
import { Trash2Icon, XIcon } from "lucide-react";

import { selectsPlanAgent } from "../../../modelSelection";
import { ProviderModelPicker } from "../../chat/ProviderModelPicker";
import { TraitsPicker } from "../../chat/TraitsPicker";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "../../settings/settingsLayout";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "../../ui/number-field";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../../ui/select";
import { Textarea } from "../../ui/textarea";
import type { useFlowModels } from "./useFlowModels";

/** What the selected agent is: its name, model, role, and whether it sends work back. */
export function FlowAgentPanel({
  environmentId,
  graph,
  agent,
  models,
  disabled,
  onChange,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly graph: FlowGraph;
  readonly agent: FlowAgent;
  readonly models: ReturnType<typeof useFlowModels>;
  readonly disabled: boolean;
  readonly onChange: (change: (graph: FlowGraph) => FlowGraph) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const entry = models.entryOf(agent.model);
  const edit = (change: Partial<FlowAgent>) =>
    onChange((current) => ({
      ...current,
      agents: current.agents.map((candidate) =>
        candidate.id === agent.id ? { ...candidate, ...change } : candidate,
      ),
    }));
  const correct = (next: FlowCorrection | null) =>
    onChange((current) => ({
      ...current,
      corrections: [
        ...current.corrections.filter(({ from }) => from !== agent.id),
        ...(next === null ? [] : [next]),
      ],
    }));
  const correction = graph.corrections.find(({ from }) => from === agent.id) ?? null;
  const named = (id: string | undefined) => graph.agents.find((candidate) => candidate.id === id);
  const targets = flowCorrectionTargets(graph, agent.id).flatMap((id) => named(id) ?? []);
  const joins = graph.links.filter(({ to }) => to === agent.id).length > 1;
  const never = gt({ context: "an agent that never sends work back" })`Never`;

  return (
    <aside
      aria-label={gt`Selected agent`}
      className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-t p-4 max-md:max-h-1/2 md:w-80 md:border-s md:border-t-0"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium">
          <T>Agent</T>
        </h2>
        <Button size="icon-xs" variant="ghost" aria-label={gt`Close`} onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="flow-agent-name">
          <T context="noun, what an agent is called">Name</T>
        </Label>
        <Input
          id="flow-agent-name"
          size="sm"
          dir="auto"
          disabled={disabled}
          value={agent.name}
          onChange={(event) => edit({ name: event.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label render={<span />}>
          <T>Model and effort</T>
        </Label>
        <div className="flex flex-wrap items-center gap-1.5">
          <ProviderModelPicker
            environmentId={environmentId}
            disabled={disabled}
            activeInstanceId={agent.model.instanceId}
            model={agent.model.model}
            lockedProvider={null}
            instanceEntries={models.entries}
            modelOptionsByInstance={models.optionsFor(agent.model)}
            isComposerOwned={false}
            triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
            settingLabel={gt`Model`}
            onInstanceModelChange={(instanceId, model) => {
              if (instanceId === agent.model.instanceId && model === agent.model.model) return;
              edit({ model: createModelSelection(instanceId, model) });
            }}
          />
          {entry === undefined ? null : (
            <TraitsPicker
              provider={entry.driverKind}
              models={entry.models}
              model={agent.model.model}
              modelOptions={agent.model.options ?? []}
              allowPromptInjectedEffort={false}
              includePlanAgent={selectsPlanAgent(agent.model.options)}
              disabled={disabled}
              triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
              onModelOptionsChange={(options) =>
                edit({
                  model: createModelSelection(agent.model.instanceId, agent.model.model, options),
                })
              }
            />
          )}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="flow-agent-prompt">
          <T context="what an agent is there to do">Role</T>
        </Label>
        <Textarea
          id="flow-agent-prompt"
          size="sm"
          rows={7}
          disabled={disabled}
          value={agent.prompt}
          placeholder={gt`What this agent does with the task.`}
          onChange={(event) => edit({ prompt: event.currentTarget.value })}
        />
        <p className="text-xs text-muted-foreground">
          <T>It also gets the task and what every agent that leads to it answered.</T>
        </p>
      </div>
      {targets.length === 0 && correction === null ? (
        joins ? (
          <p className="text-xs text-muted-foreground">
            <T>
              It waits for every branch that leads to it. It cannot send work back, since
              corrections stay inside one branch.
            </T>
          </p>
        ) : null
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="flow-agent-correction">
            <T>Sends work back to</T>
          </Label>
          <Select
            disabled={disabled}
            value={correction?.to ?? ""}
            onValueChange={(to) =>
              correct(to ? { from: agent.id, to, max: correction?.max ?? 2 } : null)
            }
          >
            <SelectTrigger size="sm" id="flow-agent-correction">
              <SelectValue>{named(correction?.to)?.name ?? never}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value="">{never}</SelectItem>
              {targets.map((candidate) => (
                <SelectItem key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          {correction === null ? null : (
            <>
              <NumberField
                size="sm"
                min={1}
                max={FLOW_MAX_CORRECTIONS}
                step={1}
                disabled={disabled}
                value={correction.max}
                onValueChange={(max) => {
                  if (max === null) return;
                  correct({ ...correction, max });
                }}
              >
                <NumberFieldGroup>
                  <NumberFieldDecrement aria-label={gt`Fewer corrections`} />
                  <NumberFieldInput aria-label={gt`Most corrections`} />
                  <NumberFieldIncrement aria-label={gt`More corrections`} />
                </NumberFieldGroup>
              </NumberField>
              <p className="text-xs text-muted-foreground">
                <T>
                  The most times it can ask for corrections. After the last one, the run stops as
                  not approved.
                </T>
              </p>
            </>
          )}
        </div>
      )}
      <Button
        size="sm"
        variant="destructive-outline"
        className="self-start"
        disabled={disabled}
        onClick={() => {
          onChange((current) => withoutFlowAgent(current, agent.id));
          onClose();
        }}
      >
        <Trash2Icon />
        <T>Remove agent</T>
      </Button>
    </aside>
  );
}
