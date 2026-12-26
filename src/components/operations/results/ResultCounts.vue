<script setup>
import { computed } from "vue";

import { MARKS, STATES, allRuns, countResults } from "@/utils/operationResults";

const props = defineProps({
  results: { type: Object, required: true },
});

const counts = computed(() => countResults(props.results));
const countWords = (words, numbers) => words.filter(([key]) => numbers[key]).map(([key, text]) => `${numbers[key]} ${text}`).join(", ");

const steps = computed(() => {
  const { steps, steps_started, steps_not_known, states } = counts.value;
  const parts = [`${steps_started} of ${steps} Steps Started`];
  // Each computer has its own result
  const computers = new Set(allRuns(props.results).map(({ paw }) => paw)).size;
  if (computers > 1) parts[0] += ` on ${computers} Computers`;
  if (steps_not_known) parts.push(`${steps_not_known} Not Known`);
  const results = countWords(Object.entries(STATES).map(([state, { text }]) => [state, text]), states);
  return [parts.join(", "), results].filter(Boolean).join(": ");
});

const marks = computed(() => countWords(Object.entries(MARKS).filter(([mark]) => mark !== "unknown"), counts.value.marks));
</script>

<template lang="pug">
.counts
    p {{ steps }}
    p(v-if="marks") {{ marks }}
</template>

<style scoped>
.counts {
  display: flex;
  flex-wrap: wrap;
  gap: 0 2rem;
}
</style>
