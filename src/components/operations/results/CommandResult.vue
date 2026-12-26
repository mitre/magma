<script setup>
import { computed } from "vue";

import { CLEANUP, MARKS, STATES, markOf, nameUser } from "@/utils/operationResults";
import { andMore } from "@/utils/utils";
import MarkNote from "./MarkNote.vue";
import ShortTime from "./ShortTime.vue";

const MOST_FOUND = 10;

// What the line of a command leaves out
const props = defineProps({
  run: { type: Object, required: true },
  label: { type: String, required: true },
  // Whether its step has other lines, so that this one needs a name
  hasOthers: { type: Boolean, default: false },
  // The start of the operation
  start: { type: String, default: "" },
  save: { type: Function, required: true },
});

const mark = computed(() => props.run.detection);
const canMark = computed(() => props.run.started && markOf(props.run) !== "not_recorded");
const hasCleanup = computed(() => props.run.started && props.run.cleanup !== "not_needed");
</script>

<template lang="pug">
div
    p.host(v-if="props.hasOthers") {{ STATES[props.run.state].text }} on {{ props.run.host || props.run.paw }}
    dl
        template(v-if="props.run.command")
            dt Command
            dd
                pre {{ props.run.command }}
        template(v-if="props.run.times.collected")
            dt Time
            dd
                ShortTime(:at="props.run.times.collected" :until="props.run.times.finished ?? ''" :start="props.start")
        template(v-if="props.run.found.length")
            dt Found
            dd
                div(v-for="(fact, index) in props.run.found.slice(0, MOST_FOUND)" :key="index") {{ fact.name }} = {{ fact.value }}
                div.dim(v-if="props.run.found.length > MOST_FOUND") {{ andMore(props.run.found.length, MOST_FOUND) }}
        template(v-if="props.run.values.length")
            dt Used
            dd
                div(v-for="(value, index) in props.run.values" :key="index")
                    | {{ value.name }} = {{ value.value }}
                    span.dim  · {{ value.from }}
        template(v-if="hasCleanup")
            dt Clean-Up
            dd(:class="{ bad: props.run.cleanup === 'failed' }") {{ CLEANUP[props.run.cleanup] }}
        template(v-if="props.run.decision")
            dt {{ props.run.decision.text }}
            dd
                | {{ props.run.decision.by }}
                template(v-if="props.run.decision.at")
                    |  · 
                    ShortTime(:at="props.run.decision.at" :start="props.start")
        template(v-if="props.run.note")
            dt Step
            dd {{ props.run.note }}
        template(v-if="mark?.set_by")
            dt Marked
            dd
                | {{ MARKS[markOf(props.run)] }} · {{ nameUser(mark) }}
                template(v-if="mark.set_at")
                    |  · 
                    ShortTime(:at="mark.set_at" :start="props.start")
        template(v-if="mark?.evidence?.length")
            dt Evidence
            dd {{ mark.evidence.join(", ") }}
        template(v-if="canMark")
            dt Note
            dd
                MarkNote(:run="props.run" :label="props.label" :save="props.save")
        template(v-if="props.run.history?.length")
            dt Earlier Marks
            dd
                div(v-for="(earlier, index) in props.run.history" :key="index")
                    | {{ [MARKS[earlier.state] ?? earlier.state, earlier.set_by && nameUser(earlier)].filter(Boolean).join(" · ") }}
                    template(v-if="earlier.set_at")
                        | {{ " · " }}
                        ShortTime(:at="earlier.set_at" :start="props.start")
                    | {{ [earlier.note, ...(earlier.evidence ?? [])].filter(Boolean).map((text) => ` · ${text}`).join("") }}
</template>

<style scoped>
.host {
  font-weight: 600;
}
dl {
  display: grid;
  grid-template-columns: 7rem minmax(0, 1fr);
  gap: 0.2rem 1rem;
  overflow-wrap: anywhere;
}
dt,
.dim {
  color: var(--dim);
}
pre {
  padding: 0.3rem 0.6rem;
  max-height: 20rem;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.bad {
  color: var(--bad);
}
@media (max-width: 600px) {
  dl {
    grid-template-columns: minmax(0, 1fr);
  }
  dd {
    margin-bottom: 0.4rem;
  }
}
</style>
