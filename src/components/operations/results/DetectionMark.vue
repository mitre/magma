<script setup>
import { computed, ref } from "vue";

import { showError } from "@/utils/errorUtil";
import { MARKS, markOf, sayNotSaved } from "@/utils/operationResults";
import { isShown, useSlow } from "@/utils/saving";

const CHOICES = ["detected", "not_detected"];

const props = defineProps({
  run: { type: Object, required: true },
  label: { type: String, required: true },
  // ({ state }, the state that the page showed) => Promise, rejected if the mark was not saved
  save: { type: Function, required: true },
});

// What somebody has ticked, until the server has answered
const wanted = ref("");
const error = ref("");
const root = ref(null);
const { isSlow, watchSlow } = useSlow();
let last = 0;

const shown = computed(() => wanted.value || markOf(props.run));

// The later tick counts, whichever answer comes first
async function tick(choice, isTicked) {
  const turn = (last += 1);
  const seen = shown.value;
  wanted.value = isTicked ? choice : "unknown";
  error.value = "";
  let problem = "";
  try {
    await watchSlow(props.save({ state: wanted.value }, seen));
  } catch (failure) {
    problem = sayNotSaved(failure);
  }
  if (turn !== last) return;
  wanted.value = "";
  error.value = problem;
  if (problem && !isShown(root.value)) showError(`${props.label}. ${problem}`);
}
</script>

<template lang="pug">
fieldset(ref="root")
    legend.is-sr-only {{ props.label }}
    label(v-for="choice in CHOICES" :key="choice")
        input(type="checkbox" :value="choice" :checked="shown === choice" @change="tick(choice, $event.target.checked)")
        |  {{ MARKS[choice] }}
    span.saving(role="status") {{ isSlow ? "Saving" : "" }}
    span.error(role="alert") {{ error }}
</template>

<style scoped>
fieldset {
  display: flex;
  flex-wrap: wrap;
  min-width: 0;
}
label {
  cursor: pointer;
}
/* No gap for the words that are not there */
label ~ label,
.saving:not(:empty) {
  margin-left: 1rem;
}
.saving {
  color: var(--dim);
}
/* In columns it stands before the boxes, so that they stay where they are */
@media (min-width: 1101px) {
  fieldset {
    justify-content: flex-end;
  }
  .saving {
    order: -1;
  }
  .saving:not(:empty) {
    margin: 0 1rem 0 0;
  }
}
.error {
  color: var(--bad);
}
.error:not(:empty) {
  flex-basis: 100%;
}
</style>
