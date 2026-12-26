<script setup>
import { computed, ref, useId } from "vue";

import { describeStep, sumUp } from "@/utils/operationResults";
import StepLine from "./StepLine.vue";

// One step that the profile uses several times: a heading, and its uses below
const props = defineProps({
  uses: { type: Array, required: true },
  // The start of the operation
  start: { type: String, default: "" },
  saveMark: { type: Function, required: true },
});

const id = useId();
const isOpen = ref(true);

// A use without a command may not know its name
const step = computed(() => props.uses.find(({ name }) => name) ?? props.uses[0]);
const technique = computed(() => describeStep(step.value).technique);
const sum = computed(() => sumUp(props.uses));
</script>

<template lang="pug">
.step-heading
    span.place
        span.is-sr-only Step 
        | {{ step.number }}
    .words
        h4
            button.fold(type="button" :aria-expanded="isOpen" :aria-controls="id" @click="isOpen = !isOpen")
                | {{ step.name ?? `Ability ${step.ability_id}` }}
                span.arrow(aria-hidden="true") {{ isOpen ? "▾" : "▸" }}
        p.technique(v-if="technique") {{ technique }}
        p.sum
            template(v-for="({ text, tone, count }, index) in sum" :key="text")
                | {{ index ? ", " : "" }}
                span(:class="tone") {{ count }} {{ text }}
//- Folded, it stays on the page: a mark on its way or a note that somebody is typing is not lost
ol.uses(:id="id" v-show="isOpen")
    li(v-for="use in props.uses" :key="use.key")
        StepLine(:step="use" :start="props.start" :saveMark="props.saveMark")
</template>

<style scoped>
/* The number has a column of its own, as in the steps with one use */
.step-heading {
  display: grid;
  grid-template-columns: 1.5rem minmax(0, 1fr);
  gap: 0 1rem;
  padding: 0.5rem 0.25rem;
  border-top: 1px solid var(--line);
  overflow-wrap: anywhere;
}
.place {
  white-space: nowrap;
}
.words {
  display: flex;
  flex-wrap: wrap;
  gap: 0 1rem;
}
.fold {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.fold:hover {
  text-decoration: underline;
}
.arrow {
  display: inline-block;
  margin-left: 0.4rem;
}
.technique {
  color: var(--dim);
}
.uses {
  list-style: none;
  margin-left: 2.5rem;
}
/* As far to the left as the steps with one use */
@media (max-width: 1100px) {
  .step-heading {
    column-gap: 0.5rem;
  }
  .uses {
    margin-left: 2rem;
  }
}
@media (max-width: 600px) {
  .step-heading {
    grid-template-columns: auto minmax(0, 1fr);
    padding: 0.5rem 0;
  }
  .uses {
    margin-left: 1rem;
  }
}
.good {
  color: var(--good);
}
.bad {
  color: var(--bad);
}
.busy {
  color: var(--busy);
}
.wait {
  color: var(--wait);
}
.dim {
  color: var(--dim);
}
</style>
