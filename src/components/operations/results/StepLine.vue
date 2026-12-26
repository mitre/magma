<script setup>
import { computed, onBeforeUpdate, onUpdated, ref, useId, watch } from "vue";

import { describeStep, markOf } from "@/utils/operationResults";
import { andMore } from "@/utils/utils";
import CommandResult from "./CommandResult.vue";
import DetailsButton from "./DetailsButton.vue";
import DetectionMark from "./DetectionMark.vue";

const MOST_FOUND = 3;
// The page cuts a line where its room ends. This only keeps very long texts out of it.
const MOST_LETTERS = 500;

// One step, one use of a step that has its name above, or one command that belongs to no step
const props = defineProps({
  step: { type: Object, required: true },
  // The start of the operation
  start: { type: String, default: "" },
  // (run, { state } or { note }, what the page showed) => Promise, rejected if the mark was not saved
  saveMark: { type: Function, required: true },
});

const id = useId();
const isOpen = ref(false);
// Closing the details keeps a note that somebody is typing
const wasOpened = ref(false);
watch(isOpen, () => (wasOpened.value = true));

const about = computed(() => describeStep(props.step));
const name = computed(() => props.step.name ?? `Ability ${props.step.ability_id}`);
const isSingle = computed(() => about.value.lines.length === 1);
// A use has only its command here, or its values
const hasWords = computed(() => Boolean(!props.step.use || about.value.command || about.value.set));
const hasDetails = computed(() => props.step.runs.length > 0 || about.value.isLonger);
// The keyboard takes the order that one sees: above the lines if these words are for all of them, otherwise after the first line
const isAbove = computed(() => !isSingle.value && hasWords.value);

// It can move when a command arrives. Then the keyboard goes with it.
const element = ref(null);
const findDetails = () => element.value.querySelector(".open");
let hadKeyboard = false;
onBeforeUpdate(() => (hadKeyboard = findDetails() === document.activeElement));
onUpdated(() => hadKeyboard && findDetails()?.focus({ preventScroll: true }));

const cut = (text) => (text.length > MOST_LETTERS ? `${text.slice(0, MOST_LETTERS)}…` : text);
const foundBy = (run) => [...new Set(run?.found.map(({ value }) => value))];
const canMark = (run) => run?.started && markOf(run) !== "not_recorded";
const label = computed(() => `${props.step.label ? `Step ${props.step.label}, ` : ""}${name.value}`);
const labelOf = (run) => `${label.value} on ${run.host || run.paw}`;
</script>

<template lang="pug">
.step(ref="element" :class="{ single: isSingle, use: props.step.use, bare: !hasWords }")
    span.place
        span.is-sr-only(v-if="props.step.label") Step {{ props.step.use && props.step.number }}
        | {{ props.step.use || props.step.label }}
    h4.name(v-if="!props.step.use") {{ name }}
    p.what(v-if="hasWords")
        template(v-if="!props.step.use")
            span.technique {{ about.technique }}
            span.dash(v-if="about.technique && (about.command || about.set)")  - 
        code(v-if="about.command") {{ cut(about.command) }}
        span.set(v-else-if="about.set") {{ cut(about.set) }}
    DetailsButton.open(v-if="hasDetails && isAbove" v-model="isOpen" :controls="id" :label="label")
    .line(v-for="(line, index) in about.lines" :key="line.run?.link_id ?? `none-${index}`")
        .result
            p
                strong(:class="line.tone")
                    span.sign(aria-hidden="true") {{ line.sign }}
                    | {{ line.text }}
                | {{ line.place && ` on ${line.place}` }}{{ line.reason && `: ${line.reason}` }}
            p.bad(v-if="line.run?.cleanup === 'failed'") Clean-Up Failed
            p.found(v-if="line.run?.found.length")
                span.dim Found: 
                span.values {{ cut(foundBy(line.run).slice(0, MOST_FOUND).join(", ")) }}
                span.rest {{ andMore(foundBy(line.run).length, MOST_FOUND) }}
        DetectionMark.mark(v-if="canMark(line.run)" :run="line.run" :label="labelOf(line.run)" :save="(...change) => props.saveMark(line.run, ...change)")
        p.own(v-if="line.command")
            code {{ cut(line.command) }}
        DetailsButton.open(v-if="hasDetails && !isAbove && index === 0" v-model="isOpen" :controls="id" :label="label")
    .more(v-if="hasDetails" :id="id" v-show="isOpen")
        template(v-if="wasOpened")
            CommandResult.command(
                v-for="run in props.step.runs" :key="run.link_id" :run="run" :label="labelOf(run)" :hasOthers="!isSingle"
                :start="props.start" :save="(...change) => props.saveMark(run, ...change)"
            )
            ul(v-if="about.isLonger" aria-label="Not Run")
                li(v-for="entry in props.step.not_run" :key="entry.paw") {{ entry.host || entry.paw }}{{ entry.text ? `: ${entry.text}` : "" }}
</template>

<style scoped>
/* One below the other, for windows without room for columns */
.step {
  display: grid;
  grid-template-columns: 1.5rem minmax(0, 1fr) auto;
  gap: 0 0.5rem;
  padding: 0.5rem 0.25rem;
  border-top: 1px solid var(--line);
  overflow-wrap: anywhere;
}
.step.use {
  padding-top: 0;
  border-top: 0;
}
.step > *,
.line > * {
  grid-column: 2 / -1;
}
/* On the line of the boxes, or of the command if there are several boxes. Without both beside the result. */
.step .open {
  grid-column: 3;
}
@media (min-width: 601px) {
  :is(.result, .own):has(+ .open) {
    grid-column: 2 / -2;
  }
}
.mark {
  grid-column: 2;
}
@media (max-width: 1100px) {
  .step:not(.single) > .what {
    grid-column: 2;
  }
}
.step > .place {
  grid-column: 1;
  white-space: nowrap;
}
.name {
  font-weight: 600;
}
.what,
.own {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dim);
}
.own {
  margin-bottom: 0.3rem;
}
.dash {
  white-space: pre;
}
code {
  padding: 0;
  background: none;
  white-space: pre;
}
.line {
  display: contents;
}
.result {
  display: flex;
  flex-wrap: wrap;
  gap: 0 1rem;
}
.result > * {
  min-width: 0;
}
/* Beside the result if there is room, otherwise below it. Only the values are cut, not how many more there are. */
.found {
  display: flex;
  max-width: 100%;
  white-space: pre;
}
.values {
  min-width: 3rem;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sign {
  margin-right: 0.4rem;
}
.more {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(28rem, 100%), 1fr));
  gap: 1rem 2rem;
  padding: 0.5rem 0;
}
.dim {
  color: var(--dim);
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
@media (min-width: 1101px) {
  .step {
    /* The last one has room for the boxes and for "Saving" */
    grid-template-columns: 1.5rem minmax(0, 1fr) minmax(0, 2fr) 18rem;
    gap: 0 1rem;
  }
  .step > .what {
    grid-column: 2 / -1;
    grid-row: 2;
    margin-right: 6rem;
  }
  .result {
    grid-column: 2 / 4;
  }
  .mark {
    grid-column: 4;
  }
  .step .open {
    grid-column: 4;
    grid-row: 2;
    justify-self: end;
  }
  /* The result of an only command stands beside the name, above its command */
  .single > .name {
    grid-column: 2;
  }
  .single .result {
    grid-column-start: 3;
    grid-row: 1;
  }
  .single .mark {
    grid-row: 1;
  }
  /* A use has no name: its command comes first */
  .step.use > .what {
    grid-column: 2 / 4;
    grid-row: 1;
    margin-right: 0;
  }
  .use:not(.single) > .open {
    grid-row: 1;
  }
  /* Below the boxes of the first line, where its command is, or will be when the steps are loaded */
  .bare .open {
    grid-row: auto;
  }
  .use.single .result {
    grid-column-start: 2;
  }
  .use.single:not(.bare) .result {
    grid-row: 2;
  }
}
/* The menu of the page takes most of a small window */
@media (max-width: 600px) {
  .step {
    grid-template-columns: minmax(0, 1fr);
    padding: 0.5rem 0;
  }
  .step > *,
  .step > .place,
  .step .open,
  .step:not(.single) > .what,
  .line > * {
    grid-column: 1;
  }
  .step .open {
    justify-self: start;
  }
  .what {
    white-space: normal;
  }
  .found {
    flex-wrap: wrap;
  }
  .rest {
    white-space: pre-wrap;
  }
  .dash {
    display: none;
  }
  code {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}
</style>
