<script setup>
import { computed, reactive, ref, inject } from "vue";
import { storeToRefs } from "pinia";
import { useCoreStore } from "@/stores/coreStore";
import { useOperationStore } from "@/stores/operationStore";
import { useExfilledStore } from "@/stores/exfilledStore";
import { useFreshLists } from "@/utils/freshLists";
import { encodePath } from "@/utils/utils";

const $api = inject("$api");
const coreStore = useCoreStore();
const exfilStore = useExfilledStore();
const operationStore = useOperationStore();
const { mainConfig } = storeToRefs(coreStore);
const { operations } = storeToRefs(operationStore);
const { files, allFiles } = storeToRefs(exfilStore);
// The menu asks for the settings too, and only the last answer counts: it can come after the one to this page
const exfilDir = computed(() => mainConfig.value.exfil_dir);
// Whether the server has said on this visit which files there are
const isLoaded = ref(false);
const selectedOperationId = ref("");
// The paths of the files with a tick, also of one that is gone from the list
const selectedFiles = ref([]);
const chosenFiles = computed(() => {
  const paths = new Set(selectedFiles.value);
  return allFiles.value.filter(({ path }) => paths.has(path));
});
const folderState = reactive({
  exfilDir: false,
});

useFreshLists(async () => {
  await coreStore.getMainConfig($api);
  await operationStore.getOperations($api);
  if (await exfilStore.loadFiles($api, selectedOperationId.value)) isLoaded.value = true;
  // Add folders to folder state (open close)
  Object.keys(files.value).forEach((agentName) => {
    folderState[agentName] ??= false;
  });
});

function toggleAllFiles() {
  selectedFiles.value = chosenFiles.value.length < allFiles.value.length ? allFiles.value.map(({ path }) => path) : [];
}

function downloadSelectedFiles() {
  chosenFiles.value.forEach(({ name, address }) => {
    let downloadAnchorNode = document.createElement("a");
    downloadAnchorNode.setAttribute("href", `/api/v2/exfil_files/${encodePath(address)}`);
    downloadAnchorNode.setAttribute("download", name);
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
  });
}
</script>

<template lang="pug">
//- Header
.content
  h2 Exfilled Files
  p Exfilled files are uploaded from an agent on a host to the server during an operation are by default stored on the server at {{ exfilDir }}
    br
    span If an operation has exfilled files, you can view and download the files here
hr

p(v-if="isLoaded && !allFiles.length") The exfill directory ({{ exfilDir }}) is empty.
.buttons(v-else-if="allFiles.length")
  button.button.is-primary.is-small(@click="toggleAllFiles()")
    span(v-text="chosenFiles.length < allFiles.length ? 'Select' : 'Unselect'")
    | &nbsp;All Files
  button.button.is-primary.is-small(:disabled="!chosenFiles.length" @click="downloadSelectedFiles()")
    span.icon
      font-awesome-icon(icon="fas fa-angle-down" aria-hidden="true")
    span Download
ul.tree(v-if="allFiles.length")
  li.root.is-flex.is-align-items-center
    span.icon
      font-awesome-icon(v-if="folderState.exfilDir" icon="fas fa-folder-open" aria-hidden="true")
      font-awesome-icon(v-if="!folderState.exfilDir" icon="fas fa-folder-closed" aria-hidden="true")
    span(v-text="exfilDir")
    span.icon(v-pressable aria-label="Files" :aria-expanded="Boolean(folderState.exfilDir)" @click="folderState.exfilDir = !folderState.exfilDir")
      font-awesome-icon(v-if="folderState.exfilDir" icon="fas fa-angle-up" aria-hidden="true")
      font-awesome-icon(v-if="!folderState.exfilDir" icon="fas fa-angle-down" aria-hidden="true")
  template(v-if="folderState.exfilDir" v-for="agentName of Object.keys(files)" :key="agentName")
    li.root-child.is-flex.is-align-items-center(v-if="agentName")
      span.icon
        font-awesome-icon(v-if="folderState[agentName]" icon="fas fa-folder-open" aria-hidden="true")
        font-awesome-icon(v-if="!folderState[agentName]" icon="fas fa-folder-closed" aria-hidden="true")
      span(v-text="agentName")
      span.icon(v-pressable aria-label="Files" :aria-expanded="Boolean(folderState[agentName])" @click="folderState[agentName] = !folderState[agentName]")
        font-awesome-icon(v-if="folderState[agentName]" icon="fas fa-angle-up" aria-hidden="true")
        font-awesome-icon(v-if="!folderState[agentName]" icon="fas fa-angle-down" aria-hidden="true")
    template(v-if="folderState[agentName] || !agentName" v-for="operation of Object.keys(files[agentName])" :key="operation")
      ul.tree
        li.agentName-child(:class="{ 'has-no-name': !operation }")
          template(v-if="operation")
            span.icon
              font-awesome-icon(icon="fas fa-dragon" aria-hidden="true")
            span(v-text="operation")
          ul.tree
            template(v-for="filename of Object.keys(files[agentName][operation])" :key="filename")
              li.agent-child
                label.checkbox
                  input(type="checkbox" class="file-checkbox" :value="files[agentName][operation][filename]" v-model="selectedFiles")
                  span.icon
                    font-awesome-icon(icon="fas fa-file" aria-hidden="true")
                  span(v-text="filename")
            li.agent-child(v-show="!Object.keys(files[agentName][operation]).length") (none)
</template>

<style>
ul.tree {
  margin: 0px 0px 0px 20px;
  list-style: none !important;
  line-height: 2em;
  font-family: Arial;
}
ul.tree li {
  position: relative;
}
ul.tree li:before {
  position: absolute;
  left: -15px;
  top: -10px;
  content: "";
  display: block;
  border-left: 1px solid #ddd;
  height: 1.7em;
  border-bottom: 1px solid #ddd;
  width: 0.6rem;
}
ul.tree li:after {
  position: absolute;
  left: -15px;
  bottom: -7px;
  content: "";
  display: block;
  border-left: 1px solid #ddd;
  height: 100%;
}
ul.tree li.root {
  margin: 0px 0px 0px -20px;
}
ul.tree li.root:before {
  display: none;
}
ul.tree li.root:after {
  display: none;
}
ul.tree li.root-child:last-child:after {
  display: none;
}
ul.tree li.agentName-child:after {
  display: none;
}
ul.tree li.has-no-name:before {
  display: none;
}
ul.tree li.has-no-name > ul.tree {
  margin: 0px;
}
ul.tree li.agent-child:nth-last-child(2):after {
  display: none;
}
ul.tree li:last-child:after {
  display: none;
}
</style>
