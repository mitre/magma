<script setup>
import { computed, inject, nextTick, onMounted, ref } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";

import { useAbilityStore } from "@/stores/abilityStore";
import { useAdversaryStore } from "@/stores/adversaryStore";
import { useObjectiveStore } from "@/stores/objectiveStore";
import { useSourceStore } from "@/stores/sourceStore";
import ObjectiveForm from "@/components/objectives/ObjectiveForm.vue";
import ObjectiveSummary from "@/components/objectives/ObjectiveSummary.vue";
import { describeError } from "@/utils/errorUtil";
import { listFacts } from "@/utils/factNames";
import { useReturn } from "@/utils/freshLists";
import { objectiveName } from "@/utils/objective";
import { andMore } from "@/utils/utils";

const $api = inject("$api");
const route = useRoute();
const router = useRouter();

const objectiveStore = useObjectiveStore();
const { objectives, defaultObjective, knowsLimits, objectivesError } = storeToRefs(objectiveStore);
const abilityStore = useAbilityStore();
const adversaryStore = useAdversaryStore();
const sourceStore = useSourceStore();

const NEW = "new";
const MOST_NAMES = 5;
// The id of the objective in the form, NEW for a new one
const editedId = ref("");
// The form stays with everything in it, also when the list comes back without its objective
const edited = ref(null);
const shownObjectives = computed(() => {
    const isMissing = edited.value && !objectives.value.some(({ id }) => id === edited.value.id);
    return isMissing ? [...objectives.value, edited.value] : objectives.value;
});
const isSaving = ref(false);
const error = ref("");
const status = ref("");
const isLoaded = ref(false);
const isGone = ref(false);
const newButton = ref(null);
const editButtons = {};

const facts = computed(() => listFacts(abilityStore.abilities ?? [], sourceStore.sources ?? []));

// What the page cannot know, because the server did not give the list
const unread = computed(() => [
    ["objectives", objectivesError.value],
    ["profiles", adversaryStore.adversariesError],
    ["abilities", abilityStore.abilitiesError],
    ["fact sources", sourceStore.sourcesError],
].filter(([, reason]) => reason));

function describeUse({ id }) {
    if (adversaryStore.adversariesError) return "Not known which profiles use it";
    // The server uses the default objective for a profile without one
    const names = (adversaryStore.adversaries ?? []).filter(({ objective }) => (objective || defaultObjective.value?.id) === id).map(({ name }) => name);
    if (!names.length) return isLoaded.value ? "Not used by a profile that you can see" : "";
    return `Used by ${names.slice(0, MOST_NAMES).join(", ")}${andMore(names.length, MOST_NAMES)}`;
}

const readLists = () => Promise.all([
    objectiveStore.getObjectives($api, { isSilent: true }),
    adversaryStore.getAdversaries($api, { isSilent: true }),
    abilityStore.getAbilities($api, { isSilent: true }),
    sourceStore.getSources($api, { isSilent: true }),
]);
useReturn(readLists);

onMounted(async () => {
    // The adversary page opens the form with ?edit=new or with the id of an objective.
    // The router scrolls to the top after a change of the address, so this comes before the form.
    const { edit: id } = route.query;
    if (id) await router.replace({ query: {} });
    await readLists();
    isLoaded.value = true;
    if (!id || objectivesError.value) return;
    if (id === NEW || objectives.value.some((objective) => objective.id === id)) edit(id);
    else isGone.value = true;
});

function edit(id) {
    editedId.value = id;
    edited.value = objectives.value.find((objective) => objective.id === id) ?? null;
    isGone.value = false;
    error.value = "";
    status.value = "";
}

// The keyboard goes on where it was
async function close(id) {
    editedId.value = "";
    edited.value = null;
    await nextTick();
    (editButtons[id] ?? newButton.value).focus();
}

async function save(objective) {
    if (isSaving.value) return;
    isSaving.value = true;
    error.value = "";
    try {
        const { id } = await objectiveStore.saveObjective($api, objective);
        status.value = `"${objectiveName(objective)}" was saved.`;
        close(id);
    } catch (reason) {
        console.error("Error saving objective", reason);
        error.value = `Not saved, your text is still here. ${describeError(reason)}`;
    }
    isSaving.value = false;
}
</script>

<template lang="pug">
.is-flex.is-flex-wrap-wrap.is-justify-content-space-between.is-align-items-center.content.mb-0
    div
        h2.m-0 Objectives
        p An objective decides when an operation stops. Choose one on an adversary profile.
    //- Only one form at a time, so that nobody loses what is typed
    button.button.is-primary(type="button" ref="newButton" @click="edit(NEW)" :disabled="Boolean(editedId || objectivesError)")
        span.icon
            font-awesome-icon(icon="fas fa-plus")
        span New Objective
hr.mt-2
p.mb-3(role="status") {{ status }}
div(role="alert")
    p.notification.is-danger(v-for="[name, reason] in unread" :key="name") The {{ name }} cannot be read. {{ describeError(reason) }}
    p.notification.is-danger(v-if="isGone") The objective that you wanted to change is not here. It was deleted, or you cannot see it.

ObjectiveForm(v-if="editedId === NEW" :facts="facts" :knowsAbilities="!abilityStore.abilitiesError" :knowsLimits="knowsLimits" :error="error" :isSaving="isSaving" @save="save" @cancel="close()")

template(v-for="objective in shownObjectives" :key="objective.id")
    ObjectiveForm(v-if="editedId === objective.id" :objective="objective" :facts="facts" :knowsAbilities="!abilityStore.abilitiesError" :knowsLimits="knowsLimits" :error="error" :isSaving="isSaving" @save="save" @cancel="close(objective.id)")
    section.box(v-else :aria-label="objectiveName(objective)")
        .is-flex.is-justify-content-space-between.is-align-items-flex-start
            div
                h3.title.is-5.mb-2 {{ objectiveName(objective) }}
                ObjectiveSummary(:objective="objective" :showName="false")
                p.used.mt-2 {{ describeUse(objective) }}
            button.button(type="button" :ref="(button) => editButtons[objective.id] = button" @click="edit(objective.id)" :disabled="Boolean(editedId || objectivesError)" :aria-label="`Edit ${objectiveName(objective)}`") Edit
</template>

<style scoped>
.used {
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
</style>
