<script setup>
import { inject, ref, computed } from "vue";
import { storeToRefs } from "pinia";
import { toast } from "bulma-toast";

import { useAdversaryStore } from "@/stores/adversaryStore";
import { useAbilityStore } from "@/stores/abilityStore";
import { useObjectiveStore } from "@/stores/objectiveStore";
import { useFilters } from "@/utils/keptFilters";
import DetailsTable from "@/components/adversaries/DetailsTable.vue";
import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import ImportModal from "@/components/adversaries/ImportModal.vue";
import { describeError } from "@/utils/errorUtil";
import { readAll, useFreshLists } from "@/utils/freshLists";

const $api = inject("$api");

const adversaryStore = useAdversaryStore();
const { adversaries, selectedAdversary } = storeToRefs(adversaryStore);
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);
const abilityStore = useAbilityStore();
const objectiveStore = useObjectiveStore();

let isAdversaryDropdownOpen = ref(false);
const filters = useFilters("adversaries", { searchQuery: "" });

let filteredAdversaries = computed(() => {
    return adversaries.value.filter((adversary) => adversary.name.toLowerCase().includes(filters.searchQuery.toLowerCase()));
});

const readAgain = useFreshLists(() => readAll(abilityStore.getAbilities($api), adversaryStore.getAdversaries($api), objectiveStore.getObjectives($api)));

function openDropdown() {
    if (isAdversaryDropdownOpen.value) return;
    isAdversaryDropdownOpen.value = true;
    readAgain();
}

function selectAdversary(adversary) {
    adversaryStore.selectAdversary(adversary);
    isAdversaryDropdownOpen.value = false;
    filters.searchQuery = "";
}

async function createAdversary() {
    try {
        await adversaryStore.createAdversary($api);
    } catch(error) {
        console.error("Error creating an adversary", error);
        toast({
            // As text, because it holds words of the server
            message: document.createTextNode(`The profile was not created. ${describeError(error)}`),
            type: "is-danger",
            dismissible: true,
            pauseOnHover: true,
            duration: 8000,
            position: "bottom-right",
        });
    }
}
</script>

<template lang="pug">
//- Header
.content
    h2 Adversaries
    p Adversary Profiles are collections of ATT&CK TTPs, designed to create specific effects on a host or network. Profiles can be used for offensive or defensive use cases.
hr

//- Adversary Selection
#select-adversary.is-flex.is-align-items-center.mb-4
    .dropdown.searchable.is-flex-grow-1.mr-2(:class="{ 'is-active': isAdversaryDropdownOpen }" @mouseenter="openDropdown()" @mouseleave="isAdversaryDropdownOpen = false" @keydown.esc="isAdversaryDropdownOpen = false")
        .dropdown-trigger
            button.button.is-fullwidth(type="button" aria-controls="adversary-list" :aria-expanded="isAdversaryDropdownOpen" @click="openDropdown()")
                span {{ selectedAdversary.name || 'Select an adversary' }} 
                span.icon.is-small
                    font-awesome-icon(icon="fas fa-angle-down" aria-hidden="true")
        #adversary-list.dropdown-menu.is-fullwidth
            .dropdown-content
                .dropdown-item 
                    input.input(v-model="filters.searchQuery" placeholder="Search for an adversary..." aria-label="Search for an adversary")
                .dropdown-divider
                button.dropdown-item(type="button" v-for="adversary in filteredAdversaries" @click="selectAdversary(adversary)" :class="{ 'is-active': adversary.adversary_id === selectedAdversary.adversary_id }") {{ adversary.name }}
                p.has-text-centered(v-if="!filteredAdversaries.length") No results
    button.button.is-primary.mr-2(type="button" @click="createAdversary()")
        span.icon 
            font-awesome-icon(icon="fas fa-plus") 
        span New Profile
    button.button.mr-2(type="button" @click="modals.adversaries.showImport = true")
        span.icon
            font-awesome-icon(icon="fas fa-file-import") 
        span Import

//- Adversary details table
DetailsTable(v-if="selectedAdversary.adversary_id")

//- Modals
ImportModal
</template>

<style scoped>
#select-adversary {
    max-width: 800px;
    margin: 0 auto;
}
</style>
