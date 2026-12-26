<script setup>
import { computed, nextTick, ref, useId } from "vue";

import FilterList from "@/components/operations/FilterList.vue";
import { listFields, noChoices } from "@/utils/linkFilter";

// The bar above the table of commands. Its fields and their values come from the commands that the operation has now.
const props = defineProps({
    links: { type: Array, required: true },
    // How many of them the table shows
    count: { type: Number, required: true },
});
const choices = defineModel("choices", { type: Object, required: true });

// One for the whole bar: the ids of the rest of the page do not depend on how many fields it offers
const barId = useId();
const bar = ref(null);
// The field whose list is open
const opened = ref("");

const fields = computed(() => listFields(props.links, choices.value));
// One value alone is no choice. But a list that is open stays, and what is chosen can be taken away.
const offered = computed(() => fields.value.filter(({ id, values, chosen }) => values.length > 1 || chosen.length || id === opened.value));
const hasChoice = computed(() => fields.value.some(({ chosen }) => chosen.length));

function setOpen(id, isOpen) {
    if (isOpen) opened.value = id;
    else if (opened.value === id) opened.value = "";
}

async function clearAll() {
    choices.value = noChoices();
    // This button goes
    await nextTick();
    bar.value?.querySelector("button").focus();
}
</script>

<template lang="pug">
.filter-bar.is-flex.is-flex-wrap-wrap.is-align-items-center.mb-3(v-if="offered.length" ref="bar" role="group" aria-label="Filter the commands")
    span.icon
        font-awesome-icon(icon="fas fa-filter")
    FilterList(
        v-for="field in offered"
        :key="field.id"
        :id="`${barId}-${field.id}`"
        :name="field.name"
        :values="field.values"
        :isOpen="field.id === opened"
        :chosen="field.chosen"
        @update:isOpen="setOpen(field.id, $event)"
        @update:chosen="choices = { ...choices, [field.id]: $event }"
    )
    button.button.is-small(v-if="hasChoice" type="button" @click="clearAll()") Clear all
    span.ml-auto(aria-live="polite") {{ count }} of {{ links.length }} commands
</template>

<style scoped>
/* An open list lies over the table, and under the control panel, which stays at the top */
.filter-bar {
    gap: 0.5rem;
    position: relative;
    z-index: 2;
}
</style>
