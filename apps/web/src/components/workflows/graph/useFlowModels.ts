import { useAtomValue } from "@effect/atom-react";
import { scheduledTaskDefaultModel } from "@t3tools/client-runtime/scheduled-task-model";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import {
  formatModelSlugName,
  getProviderOptionCurrentLabel,
  getProviderOptionDescriptors,
} from "@t3tools/shared/model";

import { useEnvironmentSettings } from "../../../hooks/useSettings";
import { getCustomModelOptionsByInstance } from "../../../modelSelection";
import { providerInstanceEntriesFor } from "../../../providerInstances";
import { useManagedPolicy } from "../../../state/managedPolicy";
import { providersIgnoringCheckedAtAtom } from "../../../state/server";

/** The models an agent of a flow can use on a server, and how its box names the one it has. */
export function useFlowModels(environmentId: EnvironmentId) {
  const settings = useEnvironmentSettings(environmentId);
  const providers = useAtomValue(providersIgnoringCheckedAtAtom(environmentId));
  const managedPolicy = useManagedPolicy(environmentId);
  const entries = providerInstanceEntriesFor(providers, settings, null);
  const entryOf = (selection: ModelSelection) =>
    entries.find((entry) => entry.instanceId === selection.instanceId);
  return {
    entries,
    entryOf,
    defaultModel: scheduledTaskDefaultModel({ settings, providers, managedPolicy }, null),
    optionsFor: (selection: ModelSelection) =>
      getCustomModelOptionsByInstance(settings, providers, selection.instanceId, selection.model, {
        keepHiddenSelection: true,
      }),
    /** The model's name and its effort, as in "Claude Opus 5.6 · High". */
    labelOf: (selection: ModelSelection) => {
      const model = entryOf(selection)?.models.find(({ slug }) => slug === selection.model);
      const effort =
        model?.capabilities == null
          ? undefined
          : getProviderOptionDescriptors({
              caps: model.capabilities,
              selections: selection.options,
            }).find(({ id }) => id === "effort" || id === "reasoningEffort");
      return [
        model?.name ?? formatModelSlugName(selection.model),
        getProviderOptionCurrentLabel(effort, selection),
      ]
        .filter(Boolean)
        .join(" · ");
    },
    /** The server has no enabled, installed provider for it, so a run would pause at this agent. */
    isMissing: (selection: ModelSelection) => {
      const entry = entryOf(selection);
      return entry === undefined || !entry.enabled || !entry.isAvailable || !entry.installed;
    },
  };
}
