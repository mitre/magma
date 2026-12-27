<script setup>
import { computed, nextTick, ref } from "vue";

import { useDialog } from "@/utils/dialog";
import { useCloseQuestion } from "@/utils/question";
import { getSystemIcon, getSystemName, sortSystems } from "@/utils/abilityUtil";
import { addUse, findVariables, removeUse, setValue, skippedSystems } from "@/utils/profileSteps";
import { isFoundOnly } from "@/utils/knownValues";
import KnownValues from "@/components/adversaries/KnownValues.vue";

// Edits a copy of the rows of one step. The profile changes with "done" and "edit-ability" only.
const props = defineProps({
    step: { type: Object, required: true },
});
const emit = defineEmits(["done", "close", "edit-ability"]);

const rows = ref(props.step.rows);
const card = ref(null);
const title = ref(null);
const knownValues = ref(null);
// Starts at the title: the known values come before the first field, but they are loaded after the window opens
useDialog(card, () => true, useCloseQuestion(card, () => true, () => emit("close")), title);

// The variables of the commands, and any other value that the step came with: { linux: ["dir.path"] }
const variables = computed(() => {
    const found = findVariables(props.step.ability);
    props.step.rows.forEach((row) => {
        Object.entries(row.values).forEach(([system, values]) => {
            found[system] = [...new Set([...(found[system] ?? []), ...Object.keys(values)])];
        });
    });
    return found;
});
const systems = computed(() => sortSystems(Object.keys(variables.value)).filter((system) => variables.value[system].length));
const traits = computed(() => [...new Set(Object.values(variables.value).flat())]);
const takesKnownValues = computed(() => traits.value.some((trait) => !isFoundOnly(props.step.ability, trait)));

function changeValue(index, system, trait, value) {
    rows.value = rows.value.map((row, i) => (i === index ? setValue(row, system, trait, value) : row));
}

async function changeUses(newRows, index) {
    rows.value = newRows;
    await nextTick();
    card.value.querySelectorAll(".use-values")[Math.min(index, newRows.length - 1)].querySelector("input").focus();
}

function addTicked({ rows: newRows, added }) {
    changeUses(newRows, Math.max(0, newRows.findIndex((row) => row.row_id === added[0])));
}

// Values that are ticked but not added yet belong to the step, too
function leave(event) {
    const newRows = knownValues.value ? knownValues.value.finish() : rows.value;
    if (newRows) emit(event, newRows);
}

function isSkipped(row, system, trait) {
    return Boolean(skippedSystems(row)[system]?.includes(trait));
}

function describeEmpty(row, system, trait) {
    if (isSkipped(row, system, trait)) return "";
    return isFoundOnly(props.step.ability, trait) ? "found by the agent" : "every known value";
}
</script>

<template lang="pug">
.modal.is-active
    .modal-background
    .modal-card.is-large(ref="card" role="dialog" aria-modal="true" aria-labelledby="step-form-title")
        form(@submit.prevent="leave('done')")
            .modal-card-head
                p#step-form-title.modal-card-title(ref="title" tabindex="-1") Step: {{ props.step.ability?.name ?? props.step.ability_id }}
            .modal-card-body
                p.block(v-if="!props.step.known") This ability is not on this server. The step and its values are kept.
                p.block(v-else-if="props.step.ability.description") {{ props.step.ability.description }}

                template(v-if="traits.length")
                    KnownValues(ref="knownValues" :rows="rows" @add="addTicked")
                    fieldset.box.use-values(v-for="(row, index) in rows" :key="row.row_id")
                        legend.is-sr-only Use {{ index + 1 }}
                        .is-flex.is-justify-content-space-between(v-if="rows.length > 1")
                            strong(aria-hidden="true") Use {{ index + 1 }}
                            button.button.is-small(type="button" @click="changeUses(removeUse(rows, row.row_id), index)" :aria-label="`Remove use ${index + 1}`") Remove
                        .table-container
                            table.table.is-fullwidth.is-narrow
                                thead
                                    tr
                                        th Variable
                                        th(v-for="system in systems" :key="system")
                                            font-awesome-icon.mr-2(:icon="getSystemIcon(system)")
                                            | {{ getSystemName(system) }}
                                tbody
                                    tr(v-for="trait in traits" :key="trait")
                                        th {{ trait }}
                                        td(v-for="system in systems" :key="system")
                                            template(v-if="variables[system].includes(trait)")
                                                input.input.is-small(
                                                    type="text"
                                                    autocomplete="off"
                                                    spellcheck="false"
                                                    :value="row.values[system]?.[trait]"
                                                    :aria-label="`${trait} on ${getSystemName(system)}, use ${index + 1}`"
                                                    :placeholder="describeEmpty(row, system, trait)"
                                                    @input="changeValue(index, system, trait, $event.target.value)")
                                                p.help.has-text-warning(v-if="isSkipped(row, system, trait)" role="status") No value: this step is skipped on {{ getSystemName(system) }}
                                            span(v-else) not used
                    button.button.mb-4(type="button" @click="changeUses(addUse(rows), rows.length)")
                        span.icon
                            font-awesome-icon(icon="fas fa-plus")
                        span Add another use
                    p.help(v-if="takesKnownValues") A value here always wins. An empty variable runs once for every value the operation knows, from its fact source or found on the way.
                p(v-else) This ability needs no values.

                details.mt-4(v-if="props.step.ability?.executors.length")
                    summary Commands
                    template(v-for="executor in props.step.ability.executors")
                        p.mt-2 {{ getSystemName(executor.platform) }} ({{ executor.name }})
                        pre {{ executor.command }}
            .modal-card-foot.is-flex.is-justify-content-flex-end
                button.button(v-if="props.step.known" type="button" @click="leave('edit-ability')") Edit Ability
                button.button(type="button" @click="emit('close')") Cancel
                button.button.is-primary(type="submit") Done
</template>

<style scoped>
/* Lets the card lay out its head, body and foot */
form {
    display: contents;
}
.modal-card-foot {
    padding: 10px;
}
/* The name of an ability can be long */
.modal-card-title {
    flex-shrink: 1;
    line-height: 1.2;
    min-width: 0;
    overflow-wrap: anywhere;
}
fieldset.box {
    /* A browser makes it as wide as its contents, unless this says otherwise */
    min-width: 0;
    border: 1px solid hsl(0, 0%, 30%);
}
.table {
    background: none;
    table-layout: fixed;
}
.table th,
.table td {
    padding: 0.5em;
    overflow-wrap: anywhere;
    /* OperationsView sets "middle !important" for every table */
    vertical-align: top !important;
}
.use-values input::placeholder {
    color: #b5b5b5;
}
summary {
    cursor: pointer;
}
</style>
