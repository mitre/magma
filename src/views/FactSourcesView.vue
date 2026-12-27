<script setup>
import { computed, ref, inject, watch } from "vue";
import { storeToRefs } from "pinia";

import { useSourceStore } from "@/stores/sourceStore.js";
import FactTable from "@/components/sources/FactTable.vue";
import RelationshipTable from "@/components/sources/RelationshipTable.vue";
import RuleTable from "@/components/sources/RuleTable.vue";
import { useFreshLists } from "@/utils/freshLists";
import { tryChange, useOnce } from "@/utils/saving";

const $api = inject("$api");
const { changeOnce } = useOnce();

const sourceStore = useSourceStore();
const { sources, selectedSource, hasUnsavedChanges } = storeToRefs(sourceStore);

let isEditingName = ref(false);
let newSourceName = ref("");
// By list of the source: the row that somebody has open, -1 or nothing for none
let openRows = ref({});

const readAgain = useFreshLists(() => sourceStore.getSources($api));

const selectedId = computed({
  get: () => selectedSource.value.id ?? "",
  set: (id) => {
    const source = sources.value.find((known) => known.id === id);
    if (!source) return;
    isEditingName.value = false;
    sourceStore.selectSource(source);
  },
});

// The rows belong to the source that was there before
watch(() => selectedSource.value.id, () => (openRows.value = {}));

// Without the time that the server gives to each fact again with every save, whoever makes it
const textOf = (entry) => JSON.stringify(entry, (field, value) => (field === "created" ? undefined : value));

// An open row stays open, unless somebody else has changed or deleted just this one. Waiting until it is closed would not do:
// what is written in it goes to the server with the whole source, and would undo what the list has got in the meantime
function followList() {
  const before = selectedSource.value;
  sourceStore.followList();
  const now = selectedSource.value;
  // After "Delete Source" there is none
  if (!now.id || now.id !== before.id) return;
  openRows.value = Object.fromEntries(Object.entries(openRows.value).map(([list, row]) => {
    const isOpenOne = (entry) => textOf(entry) === textOf(before[list][row]);
    return [list, isOpenOne(now[list][row]) ? row : now[list].findIndex(isOpenOne)];
  }));
}

// Also when the last answer to a save is there, and while the form for the name is open: the rows below it can be saved, too.
// Only a source that somebody else has deleted stays until that form is closed. When its name is saved, it is made again
watch([sources, isEditingName, hasUnsavedChanges], () => {
  const isListed = sources.value.some(({ id }) => id === selectedId.value);
  if (isListed || !isEditingName.value) followList();
});

function saveSource() {
  selectedSource.value.name = newSourceName.value;
  tryChange("fact source", "saved", () => sourceStore.saveSource($api));
  isEditingName.value = false;
}

// When the server refuses, the chosen source stays
function createSource(duplicate) {
  changeOnce("fact source", "created", async () => sourceStore.selectSource(await sourceStore.createSource($api, duplicate)), duplicate && selectedId.value);
}

function deleteSource() {
  changeOnce("fact source", "deleted", () => sourceStore.deleteSource($api), `delete ${selectedId.value}`);
}

function downloadSource() {
  $api.get(`/api/v2/sources/${selectedSource.value.id}`)
    .then((res) => {
      const dataURL = `data:text/json;charset=utf-8,${encodeURIComponent(
        JSON.stringify(res, null, 2)
      )}`;
      const fileName = `${selectedSource.value.name}.json`;
      const elem = document.createElement("a");
      elem.setAttribute("href", dataURL);
      elem.setAttribute("download", fileName);
      elem.click();
      elem.remove();
    })
    .catch((error) => {
      console.error(error);
    });
}
</script>

<template lang="pug">
//- Header
//- In a narrow window the buttons of the chosen source get a line of their own
.columns.is-multiline.mb-0.sources-header
    .column.is-narrow.m-0.content
        h2.m-0 Fact Sources
    .column.m-0
        .is-flex.is-justify-content-center.is-flex-wrap-wrap
            .control.mr-2
                .select
                    select.has-text-centered(v-model="selectedId" @mouseenter="readAgain()" @focus="readAgain()")
                        option(disabled selected value="") Select a source 
                        option(v-for="source in sources" :key="source.id" :value="source.id") {{ source.name }}
            button.button.is-primary.mr-2(type="button" @click="createSource(false)") 
                span.icon
                    font-awesome-icon(icon="fas fa-plus") 
                span New Source
    .column.is-narrow.m-0.ml-auto
        .buttons.is-justify-content-right(v-if="selectedSource.id")
            button.button.mr-2(@click="downloadSource" type="button")
                span.icon
                    font-awesome-icon(icon="fas fa-save")
                span Download Report
            button.button.mr-2(type="button" @click="createSource(true)")
                span.icon
                    font-awesome-icon(icon="far fa-copy")
                span Duplicate Source
            button.button.is-danger.is-outlined(type="button" @click="deleteSource()")
                span.icon
                    font-awesome-icon(icon="fas fa-trash")
                span Delete Source
hr.mt-2

.content(v-if="selectedSource.id")
    .is-flex(v-if="!isEditingName")
        h3 {{ selectedSource.name }}
        button.button.ml-3(@click="newSourceName = selectedSource.name; isEditingName = true;")
            span.icon
                font-awesome-icon(icon="fas fa-pencil-alt")
    .is-flex(v-else)
        .field.mr-2
            .control
                input.input(type="text" v-model="newSourceName")
        button.button.is-primary.mr-2(@click="saveSource()") Save
        button.button.mr-2(@click="isEditingName = false") Cancel

    .tile.is-ancestor.is-flex-wrap-wrap
        .tile.is-parent
            article.tile.is-child
                .box.content
                    h3 Facts
                    FactTable(v-model:row="openRows.facts")
        .tile.is-parent
            article.tile.is-child
                .box.content
                    h3 Rules
                    RuleTable(v-model:row="openRows.rules")
        .tile.is-parent
            article.tile.is-child
                .box.content
                    h3 Relationships
                    RelationshipTable(v-model:row="openRows.relationships")

</template>

<style scoped>
/* The button for a new source stays beside the list */
.sources-header > .column:nth-child(2) {
  min-width: max-content;
}

/* Each part takes a line of its own when it needs it, but never more: a wider table scrolls inside its part */
.tile .tile {
  max-width: 100%;
}
/* The facts and the rules have few columns, so they stand beside each other as soon as both have room,
   also for a line that is being filled in */
.tile :deep(.table-container > .table:not(.is-dense)) {
  min-width: calc(0.9 * var(--size-table));
}
/* A field that is being filled in shows its example words, also beside long values */
.tile :deep(.table:not(.is-dense) td > .input) {
  min-width: calc(1.2 * var(--size-field-small));
}
</style>
