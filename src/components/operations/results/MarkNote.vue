<script setup>
import { computed, ref, watch } from "vue";

import { showError } from "@/utils/errorUtil";
import { sayNotSaved } from "@/utils/operationResults";
import { isShown, useSlow } from "@/utils/saving";

const props = defineProps({
  run: { type: Object, required: true },
  label: { type: String, required: true },
  // ({ note }, the note that the page showed) => Promise, rejected if the note was not saved
  save: { type: Function, required: true },
});

const saved = computed(() => props.run.detection?.note ?? "");
const note = ref(saved.value);
const isSaving = ref(false);
// The last note of the server that somebody could read here
let seen = saved.value;
const error = ref("");
const root = ref(null);
const { isSlow, watchSlow } = useSlow();

const isChanged = computed(() => note.value !== saved.value);

// The results load again every few seconds: keep what somebody is typing
watch(saved, (now) => {
  if (note.value === seen) note.value = now;
  if (note.value === now) seen = now;
});

async function submit() {
  if (isSaving.value || !isChanged.value) return;
  isSaving.value = true;
  error.value = "";
  const wanted = note.value;
  try {
    await watchSlow(props.save({ note: wanted }, seen));
    seen = wanted;
  } catch (failure) {
    error.value = sayNotSaved(failure);
    if (!isShown(root.value)) showError(`${props.label}. ${error.value}`);
    // The message shows the note of somebody else. Who saves again wants to replace it.
    seen = failure.note ?? seen;
  }
  isSaving.value = false;
}
</script>

<template lang="pug">
form(ref="root" @submit.prevent="submit()")
    input.input.is-small(type="text" maxlength="2000" :aria-label="`Note, ${props.label}`" v-model="note")
    button.button.is-small(type="submit" :aria-disabled="!isChanged || isSaving" :aria-label="`Save Note, ${props.label}`") Save
    span.saving(role="status") {{ isSlow ? "Saving" : "" }}
    span.error(role="alert") {{ error }}
</template>

<style scoped>
form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
.input {
  flex: 0 1 30rem;
  min-width: 0;
}
.button[aria-disabled="true"] {
  opacity: 0.6;
}
.saving {
  color: var(--dim);
}
.error {
  color: var(--bad);
}
</style>
