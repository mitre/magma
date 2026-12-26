<script setup>
import { computed, inject, onBeforeUnmount, ref, shallowRef, watch } from "vue";

import { useAbilityStore } from "@/stores/abilityStore";
import { useCoreStore } from "@/stores/coreStore";
import { useOperationStore } from "@/stores/operationStore";
import { describeFailure } from "@/utils/errorUtil";
import { MARKS, describeConflict, findWaiting, holdBack, isOver, readOperation, readSteps } from "@/utils/operationResults";
import { usePacedLoad } from "@/utils/liveUpdates";
import { resultsToCsv } from "@/utils/resultsCsv";
import { saveInTurn } from "@/utils/saving";
import ResultCounts from "./ResultCounts.vue";
import StepLadder from "./StepLadder.vue";
import WaitingCommands from "./WaitingCommands.vue";

const props = defineProps({ operation: { type: Object, required: true } });

const $api = inject("$api");
const abilityStore = useAbilityStore();
const coreStore = useCoreStore();
const operationStore = useOperationStore();

const answer = shallowRef(null);
const message = ref("");
// The marks that the server told while somebody saved one, until the steps asked for after that are here: { mark, asked }
const newMarks = ref(new Map());
const canAskForSteps = ref(true);
const hasFailed = ref(false);
let asked = 0;
let shown = 0;
let hasAskedForAbilities = false;
let hasLeft = false;
onBeforeUnmount(() => (hasLeft = true));

// Only the steps tell which values are secret
const isLoaded = computed(() => Boolean(answer.value) || !canAskForSteps.value);
const results = computed(() => {
  if (answer.value) return withNewMarks(readSteps(answer.value, props.operation));
  const known = readOperation(props.operation, abilityStore.abilities);
  return withNewMarks(isLoaded.value ? known : holdBack(known));
});
const waiting = computed(() => findWaiting(props.operation, results.value));
// An operation that runs by itself asks for nothing
const canWait = computed(() => !isOver(props.operation) && (waiting.value.length > 0 || !props.operation.autonomous));

// The report is worked out from all steps, so it is asked for only after a change. That an agent was heard again is none.
const operationParts = computed(() => {
  const { chain, host_group, ...others } = props.operation;
  return JSON.stringify([others, host_group?.map(({ paw }) => paw)]);
});
const loadAgain = usePacedLoad(loadSteps);
watch([() => props.operation.chain, operationParts], () => loadAgain(props.operation.id), { immediate: true });
watch(() => props.operation.id, () => {
  message.value = "";
  hasFailed.value = false;
});
watch(results, nameSteps, { immediate: true });

// Servers without this call answer 404. Then the view shows what the operation itself tells. Resolves to false after another error.
async function loadSteps(options) {
  const { id } = props.operation;
  if (answer.value?.operation?.id !== id) answer.value = null;
  if (!canAskForSteps.value) return;
  const turn = (asked += 1);
  try {
    const { data } = await $api.get(`/api/v2/operations/${encodeURIComponent(id)}/steps`, options);
    if (id !== props.operation.id || turn < shown) return;
    shown = turn;
    hasFailed.value = false;
    canAskForSteps.value = Array.isArray(data?.steps);
    answer.value = canAskForSteps.value ? data : null;
    newMarks.value.forEach((known, linkId) => known.asked < turn && newMarks.value.delete(linkId));
  } catch (error) {
    if (error.response?.status === 404) canAskForSteps.value = false;
    else {
      hasFailed.value = id === props.operation.id;
      console.error("Error getting the steps of the operation", error);
      return false;
    }
  }
}

function nameSteps() {
  if (hasAskedForAbilities || abilityStore.abilities.length || results.value.steps.every((step) => step.name)) return;
  hasAskedForAbilities = true;
  abilityStore.getAbilities($api);
}

// Resolves to the reason when the server did not take it
async function decide(command, isApproved) {
  const action = isApproved ? "Approved" : "Skipped";
  message.value = "";
  try {
    await operationStore.updateLink($api, isApproved ? -3 : -2, null, { id: command.link_id });
    message.value = `${action}: ${command.name} on ${command.host}`;
    return "";
  } catch (error) {
    return describeFailure(error, "command", action.toLowerCase());
  }
}

// Without the steps, only the times tell which mark is the later one
function markNow({ link_id, detection }) {
  const { mark } = newMarks.value.get(link_id);
  return answer.value || mark?.set_at >= (detection?.set_at ?? "") ? mark : detection;
}

function withNewMarks(results) {
  const mark = (run) => (newMarks.value.has(run.link_id) ? { ...run, detection: markNow(run) } : run);
  return { ...results, steps: results.steps.map((step) => ({ ...step, runs: step.runs.map(mark) })), other_runs: results.other_runs.map(mark) };
}

/*
 * `change` is a state or a note, `seen` what the page showed in its place. The server wants the whole mark, and somebody else
 * may have marked the command since this page was loaded. So the rest comes from the server, right before.
 */
function saveMark(run, change, seen) {
  const { id } = props.operation;
  const keep = (mark) => newMarks.value.set(run.link_id, { mark, asked });
  return saveInTurn(run.link_id, async () => {
    const mark = (await $api.get(`/api/v2/operations/${encodeURIComponent(id)}/links/${encodeURIComponent(run.link_id)}`)).data.detection;
    const { state = "unknown", note = "", evidence = [] } = mark ?? {};
    const conflict = describeConflict(change, seen, mark);
    if (conflict) {
      keep(mark);
      throw Object.assign(new Error(conflict), { note });
    }
    const { data } = await $api.put(`/api/v2/operations/${encodeURIComponent(id)}/links/${encodeURIComponent(run.link_id)}/detection`, {
      state, note, evidence, ...change,
    });
    keep(data.detection);
    const what = "note" in change ? "Note" : MARKS[change.state];
    message.value = `Saved: ${what}, ${run.name ?? `Ability ${run.ability_id}`} on ${run.host || run.paw}`;
    // For the earlier marks. Nothing waits for it. Who has left and come back sees the results in a new view, which knows only the store.
    if (answer.value && !hasLeft) loadSteps();
    else operationStore.getOperation($api, id);
  });
}

function exportResults() {
  // The mark at the start tells a spreadsheet that the text is UTF-8
  const blob = new Blob(["\ufeff", resultsToCsv(results.value)], { type: "text/csv;charset=utf-8" });
  operationStore.createDownloadReport(blob, "csv", "results");
}
</script>

<template lang="pug">
.results
    p.is-sr-only(role="status") {{ message }}
    WaitingCommands(v-if="canWait" :commands="waiting" :decide="decide")
    section.box
        h3.is-sr-only Results
        .top
            ResultCounts.count(:results="results")
            button.button.is-small(type="button" :disabled="!isLoaded" @click="exportResults()") Export CSV
        .mb-3(v-if="hasFailed && !isLoaded")
            span(role="alert") Not Loaded: commands and values
            button.button.is-small.ml-3(type="button" @click="loadSteps()") Try Again
        StepLadder(:key="props.operation.id" :results="results" :start="props.operation.start ?? ''" :saveMark="saveMark")
        p.missing.mt-3(v-if="results.missing.length") Not Recorded: {{ results.missing.join(", ") }}
        p.mt-3(v-if="coreStore.enabledPlugins.includes('debrief')")
            router-link.report(to="/plugins/debrief") Full Report
</template>

<style scoped>
.results {
  --good: #5fd0a6;
  --bad: #ff8f80;
  --wait: #f7db89;
  --busy: #8db8ff;
  --dim: #b5b5b5;
  --line: #5a5a5a;
  margin-bottom: 4rem;
}
.results :deep(code) {
  color: inherit;
}
.results :deep(:is(.details, .fold, input[type="checkbox"]):focus-visible) {
  outline: 2px solid var(--busy);
  outline-offset: 2px;
}
/* The control panel covers what is below it */
.results :deep(:focus) {
  scroll-margin-top: 11rem;
}
.top {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  align-items: center;
  margin-bottom: 0.75rem;
}
.count {
  flex: 1 1 20rem;
}
.report {
  text-decoration: underline;
}
.missing {
  color: var(--dim);
}
</style>
