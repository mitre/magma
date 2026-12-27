<script setup>
import { computed, inject, ref, watch } from "vue";

import { useObjectiveStore } from "@/stores/objectiveStore";
import { capitalize } from "@/utils/factNames";
import { countUnreadable, readObjective, readSource } from "@/utils/objective";
import { andMore } from "@/utils/utils";

// Shows an objective, or with `operation` a strip, low and wide: the one of an operation and how far it is.
// The strip also tells screen readers when a goal is reached.
const props = defineProps({
    objective: { type: Object, default: null },
    // Instead of `objective`: the one of a profile. Without an id: the default one
    objectiveId: { type: String, default: "" },
    operation: { type: Object, default: null },
    // The fact source of a new operation
    source: { type: Object, default: null },
    showName: { type: Boolean, default: true },
});

const MOST_VALUES = 3;

const $api = inject("$api");
const objectiveStore = useObjectiveStore();

const announcement = ref("");

const id = computed(() => props.objectiveId || objectiveStore.defaultObjective?.id);
const stored = computed(() => {
    if (props.operation) return props.operation.objective;
    return props.objective ?? objectiveStore.objectives.find((objective) => objective.id === id.value);
});
const objective = computed(() => (stored.value ? readObjective(stored.value, props.operation) : null));
const missingId = computed(() => (props.operation || stored.value || !objectiveStore.objectives.length ? "" : id.value));

const limits = computed(() =>
    Object.entries(objective.value.limits).filter(([, most]) => most).map(([unit, most]) => `${most} ${most === 1 ? unit.slice(0, -1) : unit}`).join(", ")
);
const used = computed(() => {
    const { limits: most, used: values } = objective.value;
    if (!values) return [];
    // The results count the steps. Here they count only against a limit.
    const units = [["Steps", "steps"], ["Minutes", "minutes"]].filter(([, unit]) => unit !== "steps" || most.steps);
    return units.map(([name, unit]) => `${name} ${values[unit]}${most[unit] ? ` of ${most[unit]}` : ""}`);
});
const known = computed(() => (props.source && objective.value ? readSource(objective.value, props.source) : { texts: [], meetsAll: false }));
// The server tells why an operation ended, but not when the reason is that every goal is reached
const isDone = computed(() => Boolean(props.operation && !props.operation.stopped_because && objective.value?.isReached));
const DONE = "All goals reached, no more steps start.";

watch(missingId, (missing) => missing && objectiveStore.findProblem($api, missing), { immediate: true });

const news = computed(() => [
    ...(objective.value?.goals ?? []).filter(({ isReached }) => isReached).map(({ text }) => `Goal reached: ${text}.`),
    ...(isDone.value ? [DONE] : []),
    ...(props.operation?.stopped_because ? [props.operation.stopped_because] : []),
]);
watch([() => props.operation?.id, news], ([operationId, now], [lastId, before]) => {
    const added = now.filter((text) => !before.includes(text));
    if (operationId !== lastId) announcement.value = "";
    else if (added.length) announcement.value = added.join(" ");
});
</script>

<template lang="pug">
.objective(:class="{ 'is-strip': props.operation }")
    p.is-sr-only(v-if="props.operation" role="status") {{ announcement }}
    template(v-if="objective")
        .head(v-if="props.showName || used.length")
            p(v-if="props.showName")
                span.dim(v-if="props.operation") Objective: 
                strong {{ objective.name }}
            ul.used(v-if="used.length" aria-label="Used so far")
                li(v-for="text in used" :key="text") {{ text }}
        p.attention(v-if="!objective.canBeRead") This objective cannot be read. Operations with it do not start.
        template(v-else)
            p(v-if="objective.purpose && !props.operation") {{ objective.purpose }}
            p.attention(v-if="objective.runsNothing") Nothing to find yet, so an operation with this objective runs no step.
            template(v-if="props.operation")
                ul.goals(v-if="objective.goals.length" aria-label="Goals")
                    li(v-for="(goal, index) in objective.goals" :key="index")
                        .state(:class="{ reached: goal.isReached }") {{ goal.state }}
                        div
                            | {{ capitalize(goal.text) }} 
                            span.trait ({{ goal.goal.target }})
                            template(v-if="goal.values.length") :
                            template(v-for="(value, position) in goal.values.slice(0, MOST_VALUES)" :key="value")
                                | {{ position ? ", " : " " }}
                                span.value(:title="value") {{ value }}
                            span.dim(v-if="goal.values.length > MOST_VALUES") {{ andMore(goal.values.length, MOST_VALUES) }}
            template(v-else-if="objective.goals.length")
                p {{ objective.goesOn ? "Looks for" : "Stops as soon as it has found" }}{{ objective.goals.length > 1 ? " all of these" : "" }}:
                ul.wanted(aria-label="Goals")
                    li(v-for="(goal, index) in objective.goals" :key="index")
                        | {{ capitalize(goal.text) }} 
                        span.trait ({{ goal.goal.target }})
            p.attention(v-if="objective.unreadable") {{ countUnreadable(objective.unreadable) }}
            p(v-if="limits && !props.operation") Limits: {{ limits }}
            p(v-if="objective.goesOn") Goes on after all goals are reached.
            p.dim(v-if="known.texts.length") Values in the fact source count too: {{ props.source.name }} has {{ known.texts.join(" and ") }}.
            p.attention(v-if="known.meetsAll") The fact source already has everything: the operation ends without running a step.
    p.attention(v-else-if="missingId") {{ objectiveStore.problems[missingId] }}
    p(v-if="isDone") {{ DONE }}
    p.attention(v-if="props.operation?.stopped_because") {{ props.operation.stopped_because }}
</template>

<style scoped>
.objective {
    overflow-wrap: anywhere;
}
.dim,
.trait {
    color: #b5b5b5;
}
.trait {
    font-size: 0.85em;
}
.attention {
    color: #f7db89;
}
.reached {
    color: #5fd0a6;
}
.head,
.used {
    display: flex;
    flex-wrap: wrap;
    column-gap: 1.5rem;
}
.head {
    justify-content: space-between;
}
.wanted {
    list-style: disc;
    margin-left: 1.25rem;
}
.goals > li {
    display: flex;
    column-gap: 1rem;
}
.state {
    flex: none;
    font-weight: 600;
    min-width: var(--size-field-small);
}
.value {
    display: inline-block;
    max-width: var(--size-field);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    vertical-align: bottom;
}
</style>
