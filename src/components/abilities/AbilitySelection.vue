<script setup>
import { ref, computed, inject } from 'vue';
import { useRoute } from "vue-router";
import { storeToRefs } from "pinia";

import { useAbilityStore } from "@/stores/abilityStore";
import CreateEditAbility from "@/components/abilities/CreateEditAbility.vue";
import AutoSuggest from "@/components/core/AutoSuggest.vue";
import { useFilters } from "@/utils/keptFilters";
import { useFreshLists } from "@/utils/freshLists";
import { useDialog } from "@/utils/dialog";

const props = defineProps({ 
    active: Boolean,
    canCreate: Boolean
});
const emit = defineEmits(['select', 'close']);
const card = ref(null);
useDialog(card, () => props.active, () => emit("close"));

const $api = inject("$api");

const abilityStore = useAbilityStore();
const { abilities, tactics, techniqueIds, techniqueNames } = storeToRefs(abilityStore);

// The window is on several pages. Each one has its own filters.
const filters = useFilters(`ability selection of ${useRoute().path}`, {
    searchQuery: "",
    tactic: "",
    techniqueId: "",
    techniqueName: "",
    isShown: false
});
let showCreateAbilityModal = ref(false);
// Stays the same object while somebody fills in the form, else the form would start anew
const newAbility = ref({});

const filteredAbilities = computed(() => {
    return abilities.value.filter((ability) => (
        ability.name.toLowerCase().includes(filters.searchQuery.toLowerCase()) &&
        ability.tactic.toLowerCase().includes(filters.tactic.toLowerCase()) &&
        ability.technique_id.toLowerCase().includes(filters.techniqueId.toLowerCase()) &&
        ability.technique_name.toLowerCase().includes(filters.techniqueName.toLowerCase())
    ));
});

const hasFiltersApplied = computed(() => {
    return filters.searchQuery || filters.tactic || filters.techniqueId || filters.techniqueName;
});

useFreshLists(() => abilityStore.getAbilities($api), () => props.active);

function clearFilters() {
    filters.searchQuery = "";
    filters.tactic = "";
    filters.techniqueId = "";
    filters.techniqueName = "";
}

function createAbility() {
    newAbility.value = {};
    showCreateAbilityModal.value = true;
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': props.active }")
    .modal-background(@click="emit('close')")
    .modal-card.is-medium(ref="card" role="dialog" aria-modal="true" aria-labelledby="select-ability-title")
        header.modal-card-head
            p#select-ability-title.modal-card-title Select Ability
        .modal-card-body
            form(@submit.prevent)
                .field
                    .control.has-icons-left
                        input.input(v-model="filters.searchQuery" type="text" placeholder="Search for an ability...")
                        span.icon.is-left
                            font-awesome-icon(icon="fas fa-search")
                .field(v-if="filters.isShown")
                    label.label Tactic
                    .control
                        AutoSuggest(v-model="filters.tactic" :items="tactics" placeholder="Tactic")
                .field(v-if="filters.isShown")
                    label.label Technique ID
                    .control
                        AutoSuggest(v-model="filters.techniqueId" :items="techniqueIds" placeholder="Technique ID")
                .field(v-if="filters.isShown")
                    label.label Technique Name
                    .control
                        AutoSuggest(v-model="filters.techniqueName" :items="techniqueNames" placeholder="Technique Name")
            .is-flex.is-justify-content-space-between.mt-2
                a(v-pressable @click="filters.isShown = !filters.isShown") {{ filters.isShown ? "Hide" : "Show" }} filters
                a(v-pressable v-if="hasFiltersApplied" @click="clearFilters()") Clear filters
            hr.mt-3
            .card.p-3.mb-2.pointer(v-pressable v-for="ability in filteredAbilities" @click="emit('select', ability)")
                .is-flex.is-flex-wrap-wrap.is-justify-content-space-between.is-align-items-center
                    span.tag.is-small.is-value {{ ability.tactic }} 
                    p.help.mt-0 {{ ability.technique_id }} - {{ ability.technique_name }}
                p.mt-1 {{ ability.name }}
                p.help {{ ability.description }}
        footer.modal-card-foot.is-flex.is-justify-content-space-between
            button.button(v-if="props.canCreate" @click="createAbility()")
                span.icon
                    font-awesome-icon(icon="fas fa-plus")
                span Create an Ability
            button.button(@click="emit('close')") Close

//- Modals
CreateEditAbility(v-if="props.canCreate" :ability="newAbility" :active="showCreateAbilityModal" :creating="true" @close="showCreateAbilityModal = false")
</template>

<style scoped>
.card {
    border: 1px solid transparent;
    overflow-wrap: anywhere;
    user-select: none;
}
.card:hover {
    border: 1px solid white;
}
</style> 
    
