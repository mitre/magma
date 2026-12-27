<script setup>
import { computed, inject, onMounted, ref } from "vue";
import { storeToRefs } from "pinia";

import { useSourceStore } from "@/stores/sourceStore";
import { describeError } from "@/utils/errorUtil";
import { findTraits, isFoundOnly, listSources, listValues } from "@/utils/knownValues";
import { addValues } from "@/utils/profileSteps";
import { MAX_WITHOUT_SEARCH } from "@/utils/utils";

const MAX_USES = 50;
const MAX_SHOWN = 200;

// Offers the values of a fact source for the variables of one step. Emits the rows with the ticked ones.
const props = defineProps({
    rows: { type: Array, required: true },
});
const emit = defineEmits(["add"]);

const $api = inject("$api");
const sourceStore = useSourceStore();
const { sources, sourcesError } = storeToRefs(sourceStore);

const ability = props.rows[0].ability;
const traits = findTraits(ability);
const tickable = traits.filter((trait) => !isFoundOnly(ability, trait));

const isLoading = ref(tickable.length > 0);
const chosenId = ref("");
const query = ref("");
// { "dir.path": ["/etc"] }
const ticked = ref({});
const status = ref(null);
clearTicks();

// The list of an earlier visit can be out of date
onMounted(async () => {
    if (!tickable.length) return;
    await sourceStore.getSources($api, { isSilent: true });
    isLoading.value = false;
});

const offered = computed(() => listSources(sources.value, tickable));
const source = computed(() => (offered.value.find((offer) => offer.source.id === chosenId.value) ?? offered.value[0])?.source);
const values = computed(() => forEachTrait((trait) => (source.value ? listValues(source.value, trait) : [])));
const shown = computed(() => forEachTrait(findShown));
const hasSearch = computed(() => Object.values(values.value).some((list) => list.length > MAX_WITHOUT_SEARCH));

// The ticked values in the order of the list
const choices = computed(() => Object.fromEntries(
    tickable
        .map((trait) => [trait, values.value[trait].map(({ value }) => value).filter((value) => isTicked(trait, value))])
        .filter(([, list]) => list.length)
));
const count = computed(() => {
    const lists = Object.values(choices.value);
    return lists.length ? lists.reduce((product, list) => product * list.length, 1) : 0;
});
// The rows with the ticked values. Not worked out for more than allowed
const change = computed(() => (count.value && count.value <= MAX_USES ? addValues(props.rows, choices.value) : null));
const uses = computed(() => change.value?.added.length ?? count.value);
const isTooMany = computed(() => uses.value > MAX_USES);
// Can also remove a use, when its variables get values that another one has
const hasChange = computed(() => !isTooMany.value && (uses.value > 0 || change.value?.rows.length < props.rows.length));
const message = computed(() => {
    if (isTooMany.value) return `${uses.value} uses. The most is ${MAX_USES} at once.`;
    return count.value && !hasChange.value ? "The step has these values already." : "";
});

function forEachTrait(getValue) {
    return Object.fromEntries(tickable.map((trait) => [trait, getValue(trait)]));
}

function clearTicks() {
    ticked.value = forEachTrait(() => []);
}

function isTicked(trait, value) {
    return ticked.value[trait].includes(value);
}

// A ticked value stays in sight whatever the search
function findShown(trait) {
    const text = query.value.trim().toLowerCase();
    return values.value[trait]
        .filter(({ value }) => value.toLowerCase().includes(text) || isTicked(trait, value))
        .filter(({ value }, index) => index < MAX_SHOWN || isTicked(trait, value));
}

function chooseSource(id) {
    chosenId.value = id;
    query.value = "";
    clearTicks();
}

function add() {
    emit("add", change.value);
    clearTicks();
}

// The rows for a form that closes without "Add", or null if it has to stay open, because too many are ticked
function finish() {
    if (isTooMany.value) {
        status.value.focus();
        return null;
    }
    return hasChange.value ? change.value.rows : props.rows;
}

defineExpose({ finish });
</script>

<template lang="pug">
section.box(v-if="traits.length" aria-labelledby="known-values-title")
    .is-flex.is-flex-wrap-wrap.is-align-items-center.mb-3
        strong#known-values-title.mr-5 Known values
        template(v-if="tickable.length")
            span(v-if="isLoading") Loading the fact sources
            span(v-else-if="sourcesError" role="alert") The fact sources cannot be read. {{ describeError(sourcesError) }}
            span(v-else-if="!source") No fact source has a value for these variables.
            template(v-else)
                label.mr-2(for="known-values-source") Fact source
                .select.is-small.mr-3
                    select#known-values-source(:value="source.id" @change="chooseSource($event.target.value)")
                        option(v-for="offer in offered" :key="offer.source.id" :value="offer.source.id") {{ offer.source.name }} ({{ offer.count }} {{ offer.count === 1 ? "value" : "values" }})
                input.input.is-small.search(v-if="hasSearch" v-model="query" type="search" placeholder="Search values" aria-label="Search values" @keydown.enter.prevent="")
    .is-flex.is-flex-wrap-wrap.variables
        fieldset(v-for="trait in traits" :key="trait")
            legend.has-text-weight-bold {{ trait }}
            p.help(v-if="!tickable.includes(trait)") Only takes a value that the same agent found. Leave it empty.
            template(v-else-if="!isLoading && !sourcesError && source")
                .values
                    //- Enter would close the form, a tick is made with the space bar
                    label(v-for="{ value, score } in shown[trait]" :key="value")
                        input.mr-2(type="checkbox" :value="value" v-model="ticked[trait]" @keydown.enter.prevent="")
                        span.value {{ value }}
                        span.score(v-if="score <= 0") &#32;score {{ score }}, runs only if ticked
                p.help(v-if="!values[trait].length") No value in this source
                p.help(v-else-if="!shown[trait].length") No results
                p.help(v-else-if="shown[trait].length < values[trait].length") {{ shown[trait].length }} of {{ values[trait].length }} shown
    .is-flex.is-align-items-center.mt-3(v-if="!isLoading && !sourcesError && source")
        button.button.mr-3(type="button" :disabled="!hasChange" @click="add()")
            span.icon
                font-awesome-icon(icon="fas fa-plus")
            span {{ hasChange && uses ? `Add ${uses} ${uses === 1 ? "use" : "uses"}` : "Add uses" }}
        span(ref="status" role="status" tabindex="-1") {{ message }}
</template>

<style scoped>
.box {
    border: 1px solid hsl(0, 0%, 30%);
}
.search {
    width: var(--size-field);
}
.variables {
    gap: 1rem;
}
fieldset {
    flex: 1 1 var(--size-field);
    min-width: 0;
}
.values {
    max-height: var(--size-list);
    overflow-y: auto;
    /* Room for the frame of the focused tick */
    padding: 3px;
    margin: 0 -3px;
}
.values label {
    display: block;
    overflow-wrap: anywhere;
}
.value {
    white-space: pre-wrap;
}
.score {
    color: #b5b5b5;
}
</style>
