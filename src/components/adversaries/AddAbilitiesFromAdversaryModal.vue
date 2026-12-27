<script setup>
import { ref, computed, inject, watch } from "vue";
import { storeToRefs } from "pinia";

import { useAdversaryStore } from "@/stores/adversaryStore";
import { useAbilityStore } from "@/stores/abilityStore";
import StepValues from "@/components/adversaries/StepValues.vue";
import { useDialog } from "@/utils/dialog";
import { readAll, useFreshLists } from "@/utils/freshLists";
import { copyStep, isListedBefore, readSteps, toSteps } from "@/utils/profileSteps";

const props = defineProps({ 
    active: Boolean,
});
const emit = defineEmits(['select', 'close']);

const $api = inject("$api");

const adversaryStore = useAdversaryStore();
const { adversaries } = storeToRefs(adversaryStore);
const abilityStore = useAbilityStore();
const { abilities } = storeToRefs(abilityStore);

const card = ref(null);
useDialog(card, () => props.active, () => emit('close'));
// The abilities first, or a step would look for a moment as if its ability were not on this server
useFreshLists(async () => {
    await readAll(abilityStore.getAbilities($api));
    await readAll(adversaryStore.getAdversaries($api));
}, () => props.active);

const adversaryId = ref("");
const steps = ref([]);

// The chosen profile may have changed since the window was open
watch(() => props.active, () => {
    adversaryId.value = "";
    steps.value = [];
});

const selectedSteps = computed(() => steps.value.filter((step) => step.selected));

function getSteps() {
    const adversary = adversaries.value.find((adversary) => adversary.adversary_id === adversaryId.value);
    const rows = readSteps(adversary.atomic_ordering, abilities.value);
    steps.value = toSteps(rows.filter((row) => !isListedBefore(rows, row))).map((step) => ({ ...step, selected: true }));
}

function selectAll(selected) {
    steps.value.forEach((step) => step.selected = selected);
}

function selectSteps() {
    emit('select', selectedSteps.value.flatMap(copyStep));
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': props.active }")
    .modal-background(@click="emit('close')")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="add-from-adversary-title")
        header.modal-card-head 
            p#add-from-adversary-title.modal-card-title Add Abilities from Adversary
        .modal-card-body 
            form(@submit.prevent)
                .field
                    label.label(for="add-from-adversary") Select an adversary
                    .control
                        .select
                            select#add-from-adversary(v-model="adversaryId" @change="getSteps()")
                                option(disabled value="") Select one...
                                option(v-for="adversary in adversaries" :value="adversary.adversary_id") {{ adversary.name }} 
            div(v-if="adversaryId")
                .buttons.mt-4
                    button.button.is-small(type="button" @click="selectAll(true)") Select All
                    button.button.is-small(type="button" @click="selectAll(false)") Unselect All
                .is-flex.is-flex-direction-column
                    label.checkbox.mb-2(v-for="step in steps" :key="step.id")
                        input.mr-2(type="checkbox" v-model="step.selected")
                        strong.mr-3 {{ step.known ? step.ability.name : `Undefined Ability ${step.ability_id}` }}
                        span.mr-3 {{ step.ability?.tactic }}
                        StepValues.ml-5(:rows="step.rows")
        footer.modal-card-foot.is-flex.is-justify-content-flex-end 
            button.button(@click="emit('close')") Close
            button.button.is-primary(@click="selectSteps()" :disabled="!selectedSteps.length")
                span.icon
                    font-awesome-icon(icon="fas fa-plus")
                span Select {{ selectedSteps.length }} Abilities
</template>
