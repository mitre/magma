<script setup>
import { computed } from "vue";

import { groupUses } from "@/utils/operationResults";
import StepLine from "./StepLine.vue";
import StepUses from "./StepUses.vue";

const props = defineProps({
  results: { type: Object, required: true },
  // The start of the operation
  start: { type: String, default: "" },
  saveMark: { type: Function, required: true },
});

const steps = computed(() => groupUses(props.results.steps));
// A command that belongs to no step gets a line like the others
const others = computed(() => props.results.other_runs.map((run) => ({ ...run, runs: [run], not_run: [] })));
</script>

<template lang="pug">
p(v-if="!props.results.steps.length") No Steps
ol.ladder
    li(v-for="uses in steps" :key="uses[0].key")
        StepUses(v-if="uses.length > 1" :uses="uses" :start="props.start" :saveMark="props.saveMark")
        StepLine(v-else :step="uses[0]" :start="props.start" :saveMark="props.saveMark")
section.mt-4(v-if="others.length")
    h3.has-text-weight-semibold Other Commands
    ul
        li(v-for="step in others" :key="step.link_id")
            StepLine(:step="step" :start="props.start" :saveMark="props.saveMark")
</template>

<style scoped>
.ladder {
  list-style: none;
}
</style>
