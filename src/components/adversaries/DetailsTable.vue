<script setup>
import { storeToRefs } from "pinia";
import { computed, nextTick, ref, reactive, watch, inject } from "vue";
import { useRouter } from "vue-router";

import { useAbilityStore } from "@/stores/abilityStore";
import { useAdversaryStore } from "@/stores/adversaryStore";
import { useObjectiveStore } from "@/stores/objectiveStore";
import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import CreateEditAbility from "@/components/abilities/CreateEditAbility.vue";
import FactBreakdownModal from "@/components/adversaries/FactBreakdownModal.vue";
import AddAbilitiesFromAdversaryModal from "@/components/adversaries/AddAbilitiesFromAdversaryModal.vue";
import AbilitySelection from "@/components/abilities/AbilitySelection.vue";
import DeleteAdversaryConfirmationModal from "./DeleteAdversaryConfirmationModal.vue";
import ObjectiveSummary from "@/components/objectives/ObjectiveSummary.vue";
import StepForm from "@/components/adversaries/StepForm.vue";
import StepValues from "@/components/adversaries/StepValues.vue";
import { getSystemIcon, getSystemName } from "@/utils/abilityUtil";
import { describeError } from "@/utils/errorUtil";
import { oneAtATime } from "@/utils/freshLists";
import { objectiveName } from "@/utils/objective";
import { copyStep, exportProfile, findDependencies, isListedBefore, moveStep, newRow, replaceStep, unknownFields } from "@/utils/profileSteps";

const $api = inject("$api");
const router = useRouter();

const adversaryStore = useAdversaryStore();
const { adversaries, selectedAdversary, selectedAdversaryRows, selectedAdversarySteps, hasUnsavedChanges } = storeToRefs(adversaryStore);
const abilityStore = useAbilityStore();
const { abilities } = storeToRefs(abilityStore);
const objectiveStore = useObjectiveStore();
const { objectives } = storeToRefs(objectiveStore);
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);

let isEditingName = ref(false);
let validation = reactive({
    name: ""
});
let isSaving = ref(false);
let saveError = ref("");

// Ability dependencies, one for each step
const dependencies = computed(() => findDependencies(selectedAdversarySteps.value));
const hasUnmetRequirements = computed(() => dependencies.value.some((step) => step.unmet.length));
const hasUndefinedAbilities = computed(() => selectedAdversarySteps.value.some((step) => !step.known));
let isTacticBreakdownActive = ref(false);
let hoveredStepId = ref(null);

// Table row drag and drop
let tableBody = ref(null);
let dragIndex = ref(null);
let dropIndex = ref(null);
// Read out by screen readers
let announcement = ref("");

// Abilities
let selectedAbility = ref({});
let selectedStep = ref(null);

// Modals
let showAbilitySelection = ref(false);
let showCreateEditAbilityModal = ref(false);
let showAddFromAdversary = ref(false);

watch(() => selectedAdversary.value.adversary_id, () => {
    isEditingName.value = false;
    validation.name = "";
    saveError.value = "";
    selectedStep.value = null;
});

// The entries of the list change when an ability is changed, created or deleted
watch(() => [...abilities.value], () => adversaryStore.updateSelectedAdversaryAbilities());

// Also when the last answer to a save is there. Not while somebody has a step in the form or under the mouse: it would no
// longer be in the profile
watch([adversaries, selectedStep, dragIndex, hasUnsavedChanges], () => {
    if (!selectedStep.value && dragIndex.value === null) adversaryStore.followList();
});

const readObjectives = oneAtATime(() => objectiveStore.getObjectives($api));

function getExecutorDetail(detail, ability) {
    const executorNameMap = new Map([
        ['psh', 'powershell'],
        ['pwsh', 'powershell core'],
        ['sh', 'shell'],
        ['cmd', 'commandline'],
    ]);
    const plats = [];
    let hasCleanup = false;
    let hasPayload = false;
    let hasParser = false;

    if(ability?.executors) {
        ability.executors.forEach((executor) => {
            if (executor.cleanup.length > 0) hasCleanup = true;
            if (executor.parsers.length > 0) hasParser = true;
            if (executor.payloads.length > 0) hasPayload = true;
            const text = `${getSystemName(executor.platform)} (${executorNameMap.get(executor.name) || executor.name})`;
            plats.push({ system: executor.platform, text });
        });
    }

    switch (detail) {
        case 'cleanup':
            return hasCleanup;
        case 'parser':
            return hasParser;
        case 'payload':
            return hasPayload;
        case 'requirements':
            return ability?.requirements?.length > 0;
        case 'platforms':
            return plats;
        default:
            return false;
    }
}

function getTacticBreakdown() {
    let counts = {};
    selectedAdversarySteps.value.forEach(({ ability }) => {
        const tactic = ability?.tactic;
        counts[tactic] ? counts[tactic] += 1 : counts[tactic] = 1;
    });
    return Object.keys(counts).sort().map((tactic) => {
        let percent = Math.ceil(counts[tactic] / selectedAdversarySteps.value.length * 10000) / 100
        return [tactic, percent]
    })
}

function hashStringToColor(str) {
    let hash = 5381;
    if(str) {
        for (let i = 0; i < str.length; i++) {
            hash = ((hash << 5) + hash) + str.charCodeAt(i);
        }
    }

    let r = (hash & 0xFF0000) >> 16;
    let g = (hash & 0x00FF00) >> 8;
    let b = hash & 0x0000FF;
    return "#" + ("0" + r.toString(16)).substr(-2) + ("0" + g.toString(16)).substr(-2) + ("0" + b.toString(16)).substr(-2);
}

// The step under the mouse shows which steps it needs and which ones it unlocks
function isHighlighted(relation, step, index) {
    const hovered = dependencies.value[selectedAdversarySteps.value.findIndex(({ id }) => id === hoveredStepId.value)];
    if (!hovered) return false;
    const isHovered = step.id === hoveredStepId.value;
    return hovered[relation].includes(step.id) || (isHovered && dependencies.value[index][relation === "needs" ? "collects" : "requires"].length > 0);
}

function getStepName(step) {
    return step.known ? step.ability.name : "Undefined Ability";
}

function getStepNotes(step) {
    const notes = [];
    const fields = [...new Set(step.rows.flatMap(unknownFields))];
    if (!step.known) notes.push(`${step.ability_id} is not on this server`);
    if (fields.length) notes.push(`Cannot be started, this version does not know: ${fields.join(", ")}`);
    if (isListedBefore(selectedAdversaryRows.value, step.rows[0])) notes.push("Does not run again: listed before without values");
    return notes;
}

function startDrag(event, index) {
    dragIndex.value = index;
    event.dataTransfer.effectAllowed = "move";
    // Firefox does not drag without data
    event.dataTransfer.setData("text/plain", "");
}

function endDrag() {
    dragIndex.value = null;
    dropIndex.value = null;
}

function dropStep(index) {
    if (dragIndex.value !== null) moveTo(dragIndex.value, index);
    endDrag();
}

// The focus is lost when a row moves or goes away
async function focusStep(index) {
    await nextTick();
    tableBody.value.querySelectorAll(".drag [role=button]")[index]?.focus();
}

function moveWithKey(from, to) {
    if (to < 0 || to >= selectedAdversarySteps.value.length) return;
    moveTo(from, to);
    focusStep(to);
}

function moveTo(from, to) {
    if (from === to) return;
    announcement.value = `${getStepName(selectedAdversarySteps.value[from])} is now step ${to + 1} of ${selectedAdversarySteps.value.length}`;
    selectedAdversaryRows.value = moveStep(selectedAdversaryRows.value, from, to);
}

function copy(step, index) {
    selectedAdversaryRows.value = replaceStep(selectedAdversaryRows.value, step.id, [...step.rows, ...copyStep(step)]);
    announcement.value = `${getStepName(step)} was copied to step ${index + 2}`;
}

function remove(step, index) {
    selectedAdversaryRows.value = replaceStep(selectedAdversaryRows.value, step.id, []);
    announcement.value = `Step ${index + 1}, ${getStepName(step)}, was removed`;
    focusStep(Math.min(index, selectedAdversarySteps.value.length - 1));
}

function changeStep(rows) {
    selectedAdversaryRows.value = replaceStep(selectedAdversaryRows.value, selectedStep.value.id, rows);
    selectedStep.value = null;
}

// Keeps the values that were typed in the form
function editAbility(rows) {
    selectedAbility.value = selectedStep.value.ability;
    changeStep(rows);
    showCreateEditAbilityModal.value = true;
}

function isNameValid() {
    const { name, description } = selectedAdversary.value;
    validation.name = name?.trim() && description?.trim() ? "" : "Name and description can't be blank";
    isEditingName.value = Boolean(validation.name);
    return !validation.name;
}

async function validateAndSaveAdversary() {
    if (isSaving.value || !isNameValid()) return;
    const { adversary_id, name } = selectedAdversary.value;
    isSaving.value = true;
    saveError.value = "";
    try {
        await adversaryStore.saveSelectedAdversary($api);
        announcement.value = `${name} was saved`;
    } catch(error) {
        console.error("Error saving adversary", error);
        // The user may have opened another profile in the meantime
        const isOpen = selectedAdversary.value.adversary_id === adversary_id;
        saveError.value = `"${name}" was not saved${isOpen ? ", your changes are still here" : ""}. ${describeError(error)}`;
    }
    isSaving.value = false;
}

function exportAdversary() {
    const yaml = exportProfile({ ...selectedAdversary.value, ...adversaryStore.editedProfile }, abilities.value);

    const blob = new Blob([yaml], { type: 'application/x-yaml' })
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = `${selectedAdversary.value.name}.yaml`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
}

function addAbilityToAdversary(ability) {
    selectedAdversaryRows.value.push(newRow(ability));
    showAbilitySelection.value = false;
}

function addStepsFromAdversary(rows) {
    selectedAdversaryRows.value.push(...rows);
    showAddFromAdversary.value = false;
}
</script>

<template lang="pug">
//- Header
.content(v-if="!isEditingName" @click="isEditingName = true")
    h3.pointer
        | {{ selectedAdversary.name }} {{ selectedAdversary.name === "New adversary" ? "(click to edit)" : "" }}
        button.button.is-small.ml-2(type="button" aria-label="Edit name and description")
            span.icon
                font-awesome-icon(icon="fas fa-pencil-alt")
    p.pointer.description {{ selectedAdversary.description }}
form.mb-4(v-else @submit.prevent)
    .field
        .control
            input.input.is-large(v-model="selectedAdversary.name" placeholder="Adversary name" aria-label="Adversary name")
    .field
        .control
            input.input(v-model="selectedAdversary.description" placeholder="Adversary description" aria-label="Adversary description")
    p.help.has-text-danger.mb-3(v-if="validation.name" role="alert") {{ validation.name }}
    button.button.is-primary(type="button" @click="isNameValid()") Done

//- Button row
.button-row.is-flex.is-flex-wrap-wrap.is-align-items-center
    button.button.mr-2(@click="showAbilitySelection = true")
        span.icon 
            font-awesome-icon(icon="fas fa-plus") 
        span Add Ability 
    button.button.mr-2(@click="showAddFromAdversary = true")
        span.icon 
            font-awesome-icon(icon="fas fa-plus") 
        span Add Adversary 
    button.button.mr-2(@click="modals.adversaries.showFactBreakdown = true")
        span.icon 
            font-awesome-icon(icon="fas fa-unlock-alt") 
        span Fact Breakdown
    .is-flex.is-align-items-center
        label.label.mb-0.mr-2(for="profile-objective") Objective
        .select.is-small.objective-select.mr-2
            select#profile-objective(v-model="selectedAdversary.objective" @mouseenter="readObjectives()" @focus="readObjectives()")
                option(v-for="objective in objectives" :key="objective.id" :value="objective.id") {{ objectiveName(objective) }}
        button.button.mr-2(type="button" aria-label="Edit Objective" v-tooltip="'Edit Objective'" :disabled="!objectives.some(({ id }) => id === selectedAdversary.objective)" @click="router.push({ name: 'objectives', query: { edit: selectedAdversary.objective } })")
            span.icon
                font-awesome-icon(icon="fas fa-pencil-alt")
        button.button.mr-2(type="button" aria-label="New Objective" v-tooltip="'New Objective'" @click="router.push({ name: 'objectives', query: { edit: 'new' } })")
            span.icon
                font-awesome-icon(icon="fas fa-plus")
    .vr 
    button.button.mr-2(@click="exportAdversary()")
        span.icon 
            font-awesome-icon(icon="fas fa-file-export") 
        span Export 
    button.button.is-success.mr-2(@click="validateAndSaveAdversary()" :class="{ 'is-loading': isSaving }")
        span.icon
            font-awesome-icon(icon="fas fa-save")
        span Save 
    button.button.is-danger.is-outlined.mr-2(@click="modals.adversaries.showDeleteConfirm = true") 
        span.icon
            font-awesome-icon(icon="fas fa-trash")
        span Delete
    span(v-if="hasUnsavedChanges") Not saved yet
ObjectiveSummary.mt-2(:objectiveId="selectedAdversary.objective" :showName="false")
div(role="alert")
    .notification.is-danger.mt-3.mb-0(v-if="saveError") {{ saveError }}
p.is-sr-only(role="status") {{ announcement }}

//- Tactic breakdown
.tactic-breakdown.pt-4.pb-4(v-pressable title="Click to expand/collapse" :class="{ 'active': isTacticBreakdownActive }" @click="isTacticBreakdownActive = !isTacticBreakdownActive")
    span.tactic-item(v-for="tactic in getTacticBreakdown()" :class="{ 'active': isTacticBreakdownActive }" :style="`width: ${tactic[1]}%; background-color: ${hashStringToColor(tactic[0])};`" v-tooltip="tactic[0]")
        span(:class="{ 'is-sr-only': !isTacticBreakdownActive }") {{ `${tactic[0]}  ${tactic[1]}%` }}

//- Ability table
.table-container.mb-5
    table.table.is-dense.is-striped.is-fullwidth.is-narrow
        thead
            tr
                th
                    span.is-sr-only Move
                th Ordering 
                th.step Name 
                th Tactic
                th.technique Technique
                th Executors
                th Requires 
                th Unlocks 
                th Payload 
                th Cleanup 
                th
                    span.is-sr-only Copy or remove
        tbody(ref="tableBody")
            tr.pointer(
                v-for="(step, index) in selectedAdversarySteps"
                :key="step.id"
                :class="{ 'row-hover': index === dropIndex, 'row-hover-above': index === dropIndex && dropIndex < dragIndex, 'row-hover-below': index === dropIndex && dropIndex > dragIndex, 'orange-row': dependencies[index].unmet.length, 'red-row': !step.known }"
                @click="selectedStep = step"
                @mouseenter="hoveredStepId = step.id"
                @focusin="hoveredStepId = step.id"
                @mouseleave="hoveredStepId = null"
                @focusout="hoveredStepId = null"
                @dragover.prevent="dropIndex = index"
                @drop.prevent="dropStep(index)"
                )
                td.drag(@click.stop draggable="true" @dragstart="startDrag($event, index)" @dragend="endDrag()")
                    span(role="button" tabindex="0" :aria-label="`Move step ${index + 1}, ${getStepName(step)}: press the up or down arrow key`" @keydown.up.prevent="moveWithKey(index, index - 1)" @keydown.down.prevent="moveWithKey(index, index + 1)") &#9776;
                td 
                    .icon-text 
                        span {{ index + 1 }}
                        span.icon.has-text-danger(v-if="!step.known")
                            font-awesome-icon(icon="fas fa-ban")
                        span.icon.has-text-warning(v-if="dependencies[index].unmet.length" v-tooltip="`No step collects: ${dependencies[index].unmet.join(', ')}`")
                            font-awesome-icon(icon="fas fa-exclamation-triangle") 
                td.step
                    button.step-name(type="button") {{ getStepName(step) }}
                    p.help.has-text-warning(v-for="note in getStepNotes(step)") {{ note }}
                    StepValues(:rows="step.rows")
                td.tactic
                    span(v-if="step.known" :style="`border-bottom: 2px ridge ${hashStringToColor(step.ability.tactic)}`") {{ step.ability.tactic }}
                td.technique {{ step.ability?.technique_name }}
                td 
                    span(v-for="{ system, text } in getExecutorDetail('platforms', step.ability)" v-tooltip="text")
                        span.icon.is-small.mr-2
                            font-awesome-icon(:icon="getSystemIcon(system)")
                        span.is-sr-only {{ text }}
                td.has-text-centered(:class="{ 'unlock': isHighlighted('unlocks', step, index) }")
                    span(v-if="getExecutorDetail('requirements', step.ability)" v-tooltip="`This ability has requirements: (${dependencies[index].requires})`")
                        span.icon.is-small
                            font-awesome-icon(icon="fas fa-lock") 
                td.has-text-centered(:class="{ 'lock': isHighlighted('needs', step, index) }")
                    span(v-if="getExecutorDetail('parser', step.ability)" v-tooltip="`This ability unlocks other abilities: (${dependencies[index].collects})`")
                        span.icon.is-small
                            font-awesome-icon(icon="fas fa-key")
                td.has-text-centered 
                    span(v-if="getExecutorDetail('payload', step.ability)" v-tooltip="'This ability uses a payload'")
                        span.icon.is-small
                            font-awesome-icon(icon="fas fa-weight-hanging")
                td.has-text-centered
                    span(v-if="getExecutorDetail('cleanup', step.ability)" v-tooltip="'This ability can clean itself up'")
                        span.icon.is-small
                            font-awesome-icon(icon="fas fa-trash")
                td.has-text-centered
                    .is-flex.is-align-items-center
                        button.button.is-small.mr-2(type="button" :aria-label="`Copy step ${index + 1}, ${getStepName(step)}`" v-tooltip="'Copy'" @click.stop="copy(step, index)")
                            span.icon.is-small
                                font-awesome-icon(icon="far fa-copy")
                        button.delete(type="button" :aria-label="`Remove step ${index + 1}, ${getStepName(step)}`" @click.stop="remove(step, index)")

.container.has-text-centered(v-if="!selectedAdversarySteps.length")
    p This profile has no abilities
.icon-text(v-if="hasUnmetRequirements")
    span.icon.has-text-warning
        font-awesome-icon(icon="fas fa-exclamation-triangle")
    span One or more of the abilities have unmet requirements, which may result in a failed operation if ran sequentially.
.icon-text.mt-2(v-if="hasUndefinedAbilities")
    span.icon.has-text-danger 
        font-awesome-icon(icon="fas fa-ban") 
    span One or more of the referenced abilities are not defined

//- Modals
AbilitySelection(:active="showAbilitySelection" @select="addAbilityToAdversary" @close="showAbilitySelection = false" :canCreate="true")

CreateEditAbility(:ability="selectedAbility" :active="showCreateEditAbilityModal" :creating="false" @close="showCreateEditAbilityModal = false")

StepForm(v-if="selectedStep" :step="selectedStep" @done="changeStep" @close="selectedStep = null" @edit-ability="editAbility")

FactBreakdownModal(:steps="selectedAdversarySteps" :dependencies="dependencies")

AddAbilitiesFromAdversaryModal(:active="showAddFromAdversary" @select="addStepsFromAdversary" @close="showAddFromAdversary = false")

DeleteAdversaryConfirmationModal
</template>

<style scoped>
.description {
    overflow-wrap: anywhere;
}

.button-row {
    row-gap: 0.5rem;
}

.objective-select,
.objective-select select {
    max-width: 14rem;
}

.drag {
    cursor: grab;
}

/* Eleven columns. What the others leave goes to the name, and then to the technique. An ordinary word stays whole. */
.step {
    max-width: var(--size-col);
    min-width: 7.5em;
}
.tactic {
    max-width: 8.5em;
    overflow-wrap: break-word;
}
.technique {
    max-width: var(--size-col);
    overflow-wrap: break-word;
}

.step-name {
    background: none;
    border: none;
    padding: 0;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    max-width: 100%;
}

.table.is-narrow th,
.table.is-narrow td {
    padding: 0.25em 0.3em;
}
.table.is-narrow th {
    font-size: var(--size-letter-small);
}

.red-row {
    border: 3px solid #8B0000;
}

.lock {
    background-color: blueviolet !important;
}
.unlock {
    background-color: coral !important;
}

.orange-row {
    border: 2px solid orange;
}

.row-hover {
    background-color: #484848 !important;
}

.row-hover-above {
  border-top: 3px solid green;
}

.row-hover-below {
  border-bottom: 3px solid green;
}

/* As wide as its part of the profile. When the names are shown, a name that has no room goes to the next line. */
.tactic-breakdown {
    display: flex;
    position: relative;
    cursor: pointer;
    user-select: none;
    transform-style: preserve-3d;
}
.tactic-breakdown.active {
    flex-wrap: wrap;
}

.tactic-item {
    border-bottom: none !important;
    height: 0.5rem;
}
.tactic-item.active {
    flex-grow: 1;
    font-size: var(--size-letter-small);
    height: auto;
    line-height: 2.5;
    max-width: 100%;
    min-width: max-content;
    padding: 0 0.5em;
}
</style>
