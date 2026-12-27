<script setup>
import { inject } from "vue";
import { storeToRefs } from "pinia";

import { useSourceStore } from "@/stores/sourceStore.js";
import { tryChange } from "@/utils/saving";

const $api = inject("$api");

const sourceStore = useSourceStore();
const { selectedSource } = storeToRefs(sourceStore);

// The open row, for the page too
const relationshipIndexToEdit = defineModel("row", { type: Number, default: -1 });

function addRelationship() {
    selectedSource.value.relationships.push({
        edge: "",
        source: {
            trait: ""
        },
        target: {
            trait: ""
        }
    });
    relationshipIndexToEdit.value = selectedSource.value.relationships.length - 1;
}

function removeRelationship(relationshipIndex) {
    selectedSource.value.relationships.splice(relationshipIndex, 1);
    saveRelationships();
}

async function saveRelationships() {
    relationshipIndexToEdit.value = -1;
    await tryChange("fact source", "saved", () => sourceStore.saveSource($api));
}
</script>

<template lang="pug">
.buttons.m-0
    button.button(@click="addRelationship()")
        span.icon
            font-awesome-icon(icon="fas fa-plus")
        span Add Relationship

.table-container
    table.table.is-dense.is-striped.is-fullwidth
        thead
            tr
                th Source Name
                th.source-value Source Value
                th Edge
                th Target Name
                th.target-value Target Value
                th
        tbody
            tr(v-for="(relationship, index) of selectedSource.relationships")
                td(:class="{ 'has-field': relationshipIndexToEdit === index }")
                    input.input(v-if="relationshipIndexToEdit === index" v-model="relationship.source.trait" placeholder="Relationship source")
                    span(v-else) {{ relationship.source.trait }}
                td
                    span {{ relationship.source.value }}
                td.edge(:class="{ 'has-field': relationshipIndexToEdit === index }")
                    input.input(v-if="relationshipIndexToEdit === index" v-model="relationship.edge" placeholder="Relationship edge")
                    span(v-else) {{ relationship.edge }}
                td(:class="{ 'has-field': relationshipIndexToEdit === index }")
                    input.input(v-if="relationshipIndexToEdit === index" v-model="relationship.target.trait" placeholder="Relationship target")
                    span(v-else) {{ relationship.target.trait }}
                td
                    span {{ relationship.target.value }}
                td
                    .buttons
                        button.button.is-primary(
                                v-if="relationshipIndexToEdit === index" @click="saveRelationships()"
                                :disabled="!relationship.source.trait || !relationship.edge || !relationship.target.trait"
                                )
                            span.icon
                                font-awesome-icon(icon="fa-save")
                        button.button(v-else @click="relationshipIndexToEdit = index")
                            span.icon
                                font-awesome-icon(icon="fa-pencil-alt")
                        button.button.is-danger.is-outlined(@click="removeRelationship(index)")
                            span.icon
                                font-awesome-icon(icon="fa-trash")

</template>

<style scoped>
/* Six columns. In the smallest window they just fit into the box around the table, with names of an ordinary length. */
.table-container > .table.is-dense {
    min-width: var(--size-table);
}
.table th,
.table td {
    padding: 0.5em 0.3em;
}
td {
    max-width: calc(var(--size-col-dense) + 2.5em);
}
/* The usual names stay whole: domain.user.password, has_password */
td:nth-child(1),
td:nth-child(4) {
    max-width: calc(var(--size-col-dense) + 5em);
}
td.edge {
    max-width: calc(var(--size-col-dense) + 1.4em);
}
/* The field says what belongs into it. Less space in the field leaves more for the values beside it. */
.has-field {
    min-width: 9.6rem;
}
.edge.has-field {
    min-width: 9rem;
}
.has-field .input {
    padding-left: 0.4em;
    padding-right: 0.4em;
}
/* A value breaks anywhere, so that the buttons stay in sight also beside three fields. A word such as administrator stays whole. */
td:nth-child(2),
td:nth-child(5) {
    min-width: 6.9em;
    overflow-wrap: anywhere;
}
/* What is left goes to the values, most of it to the target: a password, a hash */
.source-value {
    max-width: var(--size-col);
    min-width: 5.5em;
    width: 22%;
}
.target-value {
    max-width: var(--size-read);
    min-width: 5.5em;
    width: 40%;
}
</style>
