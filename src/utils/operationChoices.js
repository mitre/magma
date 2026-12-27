import { computed, ref } from "vue";

import { useAdversaryStore } from "@/stores/adversaryStore";
import { useAgentStore } from "@/stores/agentStore";
import { useCoreStore } from "@/stores/coreStore";
import { useObjectiveStore } from "@/stores/objectiveStore";
import { useSourceStore } from "@/stores/sourceStore";
import { readAll } from "@/utils/freshLists";

// The name of the server for an operation without a profile, see _construct_and_dump_adversary() in operation_api_manager.py
export const NO_ADVERSARY = "ad-hoc";
// The fact source that the server takes when none is given, see _construct_and_dump_source() there
const DEFAULT_SOURCE = "basic";

/*
 * The profile, the fact source, the planner and the group of agents of an operation that starts now or later. The first three
 * are kept by id, so that a choice stays when the lists are read again.
 */
export function useOperationChoices($api) {
  const adversaryStore = useAdversaryStore();
  const agentStore = useAgentStore();
  const coreStore = useCoreStore();
  const objectiveStore = useObjectiveStore();
  const sourceStore = useSourceStore();

  // "" is an operation without a profile
  const adversaryId = ref("");
  const sourceId = ref("");
  const plannerId = ref("");
  const adversary = computed(() => adversaryStore.adversaries.find(({ adversary_id }) => adversary_id === adversaryId.value));
  const source = computed(() => sourceStore.sources.find(({ id }) => id === sourceId.value));
  // "" stands for all groups
  const group = ref("");
  // The chosen one stays in sight when its last agent is gone
  const groups = computed(() => [...new Set([...agentStore.agentGroups, group.value])].filter(Boolean));
  const planner = computed(() => coreStore.planners.find(({ id }) => id === plannerId.value));

  // Only where nobody has chosen anything
  function chooseDefaults() {
    sourceId.value ||= sourceStore.sources.find(({ name }) => name === DEFAULT_SOURCE)?.id ?? "";
    plannerId.value ||= coreStore.planners[0]?.id ?? "";
  }

  async function readChoices() {
    await readAll(
      agentStore.getAgents($api),
      adversaryStore.getAdversaries($api),
      objectiveStore.getObjectives($api),
      sourceStore.getSources($api),
      coreStore.getObfuscators($api),
      coreStore.getPlanners($api)
    );
    chooseDefaults();
  }

  // Names every choice that was deleted in the meantime. The server refuses such an operation, too, and names only the first one.
  function describeMissing() {
    const missing = [
      ["adversary profile", adversaryId.value && !adversary.value],
      ["fact source", sourceId.value && !source.value],
      ["planner", plannerId.value && !planner.value],
    ].filter(([, isMissing]) => isMissing).map(([name]) => name);
    return missing.length ? `The chosen ${missing.join(" and the chosen ")} cannot be found any more. Choose again.` : "";
  }

  return { sources: computed(() => sourceStore.sources), adversaryId, sourceId, plannerId, group, groups, adversary, source, chooseDefaults, readChoices, describeMissing };
}
