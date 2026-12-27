<script setup>
import {
  inject,
  nextTick,
  ref,
  onBeforeUnmount,
  computed,
  watch,
} from "vue";
import { storeToRefs } from "pinia";
import { toast } from "bulma-toast";

//Graph imports
import Graph from "@/components/operations/Graph.vue";

import OutputModal from "@/components/operations/OutputModal.vue";
import CreateModal from "@/components/operations/CreateModal.vue";
import DeleteModal from "@/components/operations/DeleteModal.vue";
import DetailsModal from "@/components/operations/DetailsModal.vue";
import DownloadModal from "@/components/operations/DownloadModal.vue";
import AgentDetailsModal from "@/components/operations/AgentDetailsModal.vue";
import { Dropdown } from "floating-vue";
import CommandPopup from "@/components/operations/CommandPopup.vue";
import OutputPopup from "@/components/operations/OutputPopup.vue";
import AddPotentialLinkModal from "@/components/operations/AddPotentialLinkModal.vue";
import ManualCommand from "@/components/operations/ManualCommand.vue";
import FilterBar from "@/components/operations/FilterBar.vue";
import OperationResults from "@/components/operations/results/OperationResults.vue";
import ObjectiveSummary from "@/components/objectives/ObjectiveSummary.vue";
import { useOperationStore } from "@/stores/operationStore";
import { useAgentStore } from "@/stores/agentStore";
import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import { useCoreStore } from "@/stores/coreStore";
import { useFilters } from "@/utils/keptFilters";
import {
  getHumanFriendlyTimeISO8601,
  b64DecodeUnicode,
  getReadableTime,
} from "@/utils/utils";
import { filterLinks, noChoices } from "@/utils/linkFilter";
import { getLinkStatus, nameOperationState } from "@/utils/operationUtil.js";
import { describeError, isRefused, showError } from "@/utils/errorUtil";
import { oneAtATime, readAll, useFreshLists } from "@/utils/freshLists";
import { showNow, useLiveUpdates } from "@/utils/liveUpdates";
import { useOnce } from "@/utils/saving";

const $api = inject("$api");
const { once, changeOnce } = useOnce();

const coreDisplayStore = useCoreDisplayStore();
const operationStore = useOperationStore();
const agentStore = useAgentStore();
const coreStore = useCoreStore();
const { modals } = storeToRefs(coreDisplayStore);

// Until the page has the operations for the first time
let isArriving = true;
const liveProblem = useLiveUpdates({
  kind: "operations",
  load: async (options) => {
    await operationStore.loadOperations($api, options, isArriving);
    isArriving = false;
  },
  loadOne: (id, options) => operationStore.loadOperation($api, id, options),
  apply: (changes) => operationStore.applyChanges(changes),
  getOpened: () => operationStore.selectedOperationID,
});

let showPotentialLinkModal = ref(false);
const potentialLinkError = ref("");
const isAddingPotentialLinks = ref(false);
let selectedOutputLink = ref(null);
// The menu that is open beside the table, "command" or "output" with the id of its step
const openMenu = ref("");
// Beside its button and above the frame of the table, always inside the window. It stays in the row, so that the keyboard goes
// from the button into it, and it keeps what somebody typed there.
const BESIDE_THE_ROW = {
    autoHide: false, container: false, disposeTimeout: null, distance: 0, noAutoFocus: true, overflowPadding: 8,
    placement: "left-start", popperClass: "command-popup", strategy: "fixed", triggers: [],
};
// Rows can come under a mouse that rests while somebody types a command
const isTyping = () => document.activeElement.matches(".link-menu textarea");
// It opens with the mouse or the keyboard, and stays open while the keyboard is in it, also when the mouse leaves. After Escape,
// and after a window that its button has opened, the keyboard is on the button again and the menu stays closed. A button that
// was pressed with the mouse has the focus, too, also when somebody comes back from another program.
const openWith = (name) => ({
    mouseenter: () => { if (!isTyping()) openMenu.value = name; },
    focusin: ({ currentTarget, relatedTarget, target }) => {
        if (target.matches(":focus-visible") && !currentTarget.contains(relatedTarget) && !currentTarget.matches("[data-closed]")) openMenu.value = name;
    },
    mouseleave: ({ currentTarget }) => { if (openMenu.value === name && !currentTarget.querySelector(":focus-visible")) openMenu.value = ""; },
    focusout: ({ currentTarget, relatedTarget }) => { if (openMenu.value === name && !currentTarget.contains(relatedTarget)) openMenu.value = ""; },
    keydown: ({ key, currentTarget }) => {
        if (key !== "Escape" || openMenu.value !== name) return;
        if (currentTarget.contains(document.activeElement)) currentTarget.querySelector("button").focus();
        openMenu.value = "";
    },
});
let showResults = ref(false);

// START SORTING AND FILTERING
const tableFilter = useFilters("operations", {
  // The choices belong to the steps of one operation
  operationID: "",
  sortBy: "",
  sortOrder: "",
  filters: noChoices(),
});

const filteredChain = computed(() => {
  const result = filterLinks(operationStore.currentOperation.chain, tableFilter.filters);

  // Sort the data
  if (tableFilter.sortBy) {
    const sortOrder = tableFilter.sortOrder === "ASC" ? 1 : -1;
    if (tableFilter.sortBy == "abilityName") {
      result.sort((a, b) => {
        if (a.ability.name < b.ability.name) return -1 * sortOrder;
        if (a.ability.name > b.ability.name) return 1 * sortOrder;
        return 0;
      });
      return result;
    } else if (tableFilter.sortBy == "tactic") {
      result.sort((a, b) => {
        if (a.ability.tactic < b.ability.tactic) return -1 * sortOrder;
        if (a.ability.tactic > b.ability.tactic) return 1 * sortOrder;
        return 0;
      });
      return result;
    }
    result.sort((a, b) => {
      if (a[tableFilter.sortBy] < b[tableFilter.sortBy]) return -1 * sortOrder;
      if (a[tableFilter.sortBy] > b[tableFilter.sortBy]) return 1 * sortOrder;
      return 0;
    });
  }
  return result;
});

const handleTableSort = (property) => {
  if (tableFilter.sortBy === property) {
    if (tableFilter.sortOrder == "ASC") {
      tableFilter.sortOrder = "DESC";
    } else {
      tableFilter.sortOrder = "";
      tableFilter.sortBy = "";
    }
  } else {
    tableFilter.sortBy = property;
    tableFilter.sortOrder = "ASC";
  }
};

const getSortIconColor = (property, direction) => {
  if (tableFilter.sortBy === property) {
    if (tableFilter.sortOrder == "ASC" && direction === "up") {
      return "#fff";
    } else if (tableFilter.sortOrder == "DESC" && direction === "down") {
      return "#fff";
    }
  }
  return "grey";
};
//END SORTING AND FILTERING

useFreshLists(() => readAll(coreStore.getObfuscators($api), agentStore.getAgents($api)));
const readObfuscators = oneAtATime(() => coreStore.getObfuscators($api));

onBeforeUnmount(() => {
  // Links that are still on their way tell their result outside the window
  addedLinks = [];
  operationStore.dropDeleted();
});

watch(() => operationStore.selectedOperationID, (id) => {
  const wasDeleted = operationStore.deletedID !== "";
  operationStore.dropDeleted();
  selectOperation();
  if (id && !wasDeleted) return;
  // The operation is gone, and the windows about it with it
  Object.assign(modals.value.operations, { showDelete: false, showDetails: false, showDownload: false, showAddManualCommand: false });
  showPotentialLinkModal.value = false;
});

const resetFilter = () => {
  tableFilter.sortBy = "";
  tableFilter.sortOrder = "";
  tableFilter.filters = noChoices();
};

function selectOperation() {
  if (operationStore.selectedOperationID === "") return;
  if (tableFilter.operationID !== operationStore.selectedOperationID) resetFilter();
  tableFilter.operationID = operationStore.selectedOperationID;
}
// The one from the last visit
selectOperation();

// Another choice for the same field goes out at once: nobody waits to stop an operation
const updateOperation = (field, value) => changeOnce("operation", "changed", () => operationStore.updateOperation($api, field, value), `${operationStore.selectedOperationID} ${field}`, value);

// The two controls show again what the operation has when the change was not made
async function updateAuto({ target }) {
  if ((await updateOperation("autonomous", target.checked ? 1 : 0)) === false) target.checked = operationStore.currentOperation?.autonomous === 1;
}

async function updateObfuscator({ target }) {
  if ((await updateOperation("obfuscator", target.value)) === false) target.value = operationStore.currentOperation?.obfuscator;
}

function isRerun() {
  return (
    operationStore.operations[operationStore.selectedOperationID].state ===
      "cleanup" ||
    operationStore.operations[operationStore.selectedOperationID].state ===
      "finished"
  );
}

function displayManualCommand() {
  showResults.value = false;
  modals.value.operations.showAddManualCommand = true;
  setTimeout(() => {
    document.getElementById("manual-input-command")?.scrollIntoView({
      behavior: "smooth",
    });
  }, 2);
}

// The links that the server has taken since the window was opened. Another try leaves them out, so that no command runs twice.
let addedLinks = [];
watch([showPotentialLinkModal, () => operationStore.selectedOperationID], () => {
  addedLinks = [];
  potentialLinkError.value = "";
});

function describeAddedLinks(count, total, error) {
  if (isRefused(error)) return count ? `Only ${count} of ${total} links were added.` : "Nothing was added.";
  return count
    ? `${count} of ${total} links were added. It is not known whether the next one was added, too. Look at the list of steps before you try again.`
    : "It is not known whether a link was added. Look at the list of steps before you try again.";
}

async function addPotentialLinks(links) {
  if (isAddingPotentialLinks.value) return;
  const added = addedLinks;
  const known = [...added];
  const chosen = links.filter((link) => {
    const index = known.indexOf(JSON.stringify(link));
    if (index >= 0) known.splice(index, 1);
    return index < 0;
  });
  const left = [...chosen];
  potentialLinkError.value = "";
  isAddingPotentialLinks.value = true;
  try {
    if (operationStore.currentOperation.state !== "running") {
      toast({
        message:
          "Operation is currently paused, and new links might not be added.",
        type: "is-warning",
        dismissible: true,
        pauseOnHover: true,
        duration: 2000,
        position: "bottom-right",
      });
    }
    await operationStore.addPotentialLinks($api, left);
    if (added === addedLinks) showPotentialLinkModal.value = false;
  } catch (error) {
    // The window stays open. Some of the links may be in the operation already.
    console.error("Error adding potential links", error);
    added.push(...chosen.slice(0, chosen.length - left.length).map((link) => JSON.stringify(link)));
    const count = links.length - left.length;
    const text = `${describeAddedLinks(count, links.length, error)} ${describeError(error)}`;
    // The window may have been closed in the meantime
    if (added !== addedLinks) showError(text);
    else {
      const next = isRefused(error) ? "Another try leaves out what was added." : "Another try leaves out what was added, and sends the next one again.";
      potentialLinkError.value = count ? `${text} ${next}` : text;
    }
  }
  isAddingPotentialLinks.value = false;
}

async function rerunOperation() {
  try {
    await operationStore.rerunOperation($api);
  } catch (error) {
    console.error("Error rerunning operation", error);
    const result = isRefused(error)
      ? "The operation was not started again."
      : "It is not known whether the operation was started again. Look at the list of operations before you try again.";
    showError(`${result} ${describeError(error)}`);
  }
}

async function rerunLink(link) {
  try {
    await operationStore.rerunLink($api, link);
  } catch (error) {
    console.error("Error rerunning link", error);
    const result = isRefused(error)
      ? "The link does not run again."
      : "It is not known whether the link runs again. Look at the list of steps before you try again.";
    showError(`${result} ${describeError(error)}`);
  }
}

async function highlightLink(linkElement) {
  if (showResults.value) {
    // The graph could not scroll to a hidden table
    showResults.value = false;
    await nextTick();
    linkElement.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  linkElement.classList.add("highlight-link");
  setTimeout(() => {
    linkElement.classList.remove("highlight-link");
  }, 2000);
}

function handleViewOutput(link) {
  // The menu would lie on the window
  openMenu.value = "";
  selectedOutputLink.value = link;
  modals.value.operations.showOutput = true;
}
// The window shows the step as it is now. When the operation is gone, it stays as it was.
watch(() => operationStore.currentOperation?.chain, (chain) => {
  selectedOutputLink.value = chain?.find(({ id }) => id === selectedOutputLink.value?.id) ?? selectedOutputLink.value;
});
</script>

<template lang="pug">
.columns.mb-0.operations-header
    .column.is-4.m-0.content
        h2.m-0 Operations
    .column.is-4.m-0
        .is-flex.is-justify-content-center
            .control.mr-2
                .select
                    select.has-text-centered(v-model="operationStore.selectedOperationID" @mouseenter="showNow()" @focus="showNow()")
                        option(disabled selected value="") Select an operation 
                        option(v-for="operation in operationStore.operations" :key="operation.id" :value="operation.id") {{ `${operation.name} - ${operation.links_total ?? operation.chain.length} decisions | ${getHumanFriendlyTimeISO8601(operation.start)}` }}
            button.button.is-primary.mr-2(@click="modals.operations.showCreate = true" type="button") 
                span.icon
                    font-awesome-icon(icon="fas fa-plus") 
                span New Operation
    .column.is-4.m-0
        .buttons.is-justify-content-right(v-if="operationStore.currentOperation")
            button.button.mr-2(@click="modals.operations.showDownload = true" type="button")
                span.icon
                    font-awesome-icon(icon="fas fa-save")
                span Download Report
            button.button.is-danger.is-outlined(@click="modals.operations.showDelete = true" type="button")
                span.icon
                    font-awesome-icon(icon="fas fa-trash")
                span Delete Operation
hr.mt-2

//- Always there, so that a screen reader reads out what comes into it
div(role="status")
    p.mb-3(v-if="operationStore.deletedID && operationStore.currentOperation") The operation "{{ operationStore.currentOperation.name }}" was deleted.
    p.mb-3.has-text-warning(v-if="liveProblem") {{ liveProblem }}

//- The server fills in the objective when the operation starts
ObjectiveSummary.box.px-4.py-3.mb-3(v-if="operationStore.currentOperation?.objective || operationStore.currentOperation?.stopped_because" :operation="operationStore.currentOperation")

Graph(@scroll="highlightLink")
//- Control Panel
.control-panel.p-0.mb-4(v-if="operationStore.currentOperation")
    .columns.m-0.p-1
        .column.is-4.pt-0.pb-0.is-flex
            .buttons
                button.button(v-if="operationStore.isOperationRunning()" @click="displayManualCommand()")
                    span.icon
                        font-awesome-icon.fa(icon="fas fa-plus")
                    span Manual Command
                button.button(v-if="operationStore.isOperationRunning()" @click="showPotentialLinkModal = true")
                    span.icon
                        font-awesome-icon.fa(icon="fas fa-plus")
                    span Potential Link
                button.button(@click="modals.operations.showDetails = true" type="button") Operation Details
        .column.is-4.pt-0.pb-0
            span.has-text-success.is-flex.is-justify-content-center {{ nameOperationState(operationStore.operations[operationStore.selectedOperationID].state) }}
            .is-flex.is-justify-content-center.is-align-items-center.pb-2
                a.icon.is-medium.ml-3.mr-3(v-pressable aria-label="Stop" v-if="!isRerun()" @click="updateOperation('state', 'cleanup')" v-tooltip="'Stop'")
                    font-awesome-icon.fa-2x(icon="fas fa-stop")
                a.icon.is-medium.ml-3.mr-3(v-pressable aria-label="Play" v-if="!isRerun() && operationStore.operations[operationStore.selectedOperationID].state === 'paused' || operationStore.operations[operationStore.selectedOperationID].state === 'run_one_link'" @click="updateOperation('state', 'running')" v-tooltip="'Play'")
                    font-awesome-icon.fa-2x(icon="fas fa-play")
                a.icon.is-medium.ml-3.mr-3(v-pressable aria-label="Pause" v-else v-if="!isRerun()" @click="updateOperation('state', 'paused')" v-tooltip="'Pause'")
                    font-awesome-icon.fa-2x(icon="fas fa-pause")
                a.icon.is-medium.ml-3.mr-3(v-pressable aria-label="Run one link" v-if ="!isRerun()" @click="updateOperation('state', 'run_one_link')" v-tooltip="'Run one link'")
                    font-awesome-icon.fa-2x(icon="fas fa-play")
                    span.mt-5 1
                a.icon.is-medium.ml-3.mr-3(v-pressable aria-label="Re-run Operation" v-if="isRerun()" @click="once(rerunOperation, operationStore.selectedOperationID)" v-tooltip="'Re-run Operation'")
                    font-awesome-icon.fa-2x(icon="fas fa-redo")
        .column.is-4.is-flex.is-justify-content-right.is-align-items-center.is-flex-wrap-wrap.pt-0.pb-0
            span.is-size-6 Obfuscator: 
            .control(v-if="operationStore.isOperationRunning()")
                .select.ml-1.mr-4
                    select(:value="operationStore.operations[operationStore.selectedOperationID].obfuscator" @change="updateObfuscator($event)" @mouseenter="readObfuscators()" @focus="readObfuscators()")
                        option(v-for="(obf, idx) in coreStore.obfuscators" :key="idx" :value="obf.name") {{ `${obf.name}` }}
            .control(v-else)
                .select.ml-1.mr-4
                    select(v-model="operationStore.operations[operationStore.selectedOperationID].obfuscator" :disabled="true")
                        option(v-for="(obf, idx) in coreStore.obfuscators" :key="idx" :value="obf.name") {{ `${obf.name}` }}
            .control(v-if="operationStore.isOperationRunning()")
                input.switch(
                    :key="operationStore.selectedOperationID"
                    :checked="operationStore.operations[operationStore.selectedOperationID].autonomous === 1" 
                    id="switchManual" 
                    type="checkbox" 
                    @change="updateAuto($event)"
                )
                label.label(for="switchManual") {{ operationStore.operations[operationStore.selectedOperationID].autonomous ? 'Autonomous' : 'Manual' }} 
            .control(v-else)
                input.switch(
                    :checked="operationStore.operations[operationStore.selectedOperationID].autonomous === 1" 
                    :disabled="true"
                    id="switchManual" 
                    type="checkbox" 
                )
                label.label(for="switchManual") {{ operationStore.operations[operationStore.selectedOperationID].autonomous ? 'Autonomous' : 'Manual' }}
        
.buttons.has-addons(v-if="operationStore.currentOperation" role="group" aria-label="View")
    button.button(type="button" :class="{ 'is-primary': !showResults }" :aria-pressed="!showResults" @click="showResults = false") Commands
    button.button(type="button" :class="{ 'is-primary': showResults }" :aria-pressed="showResults" @click="showResults = true") Results

OperationResults(v-if="showResults && operationStore.currentOperation" :operation="operationStore.currentOperation")

FilterBar(v-if="operationStore.currentOperation && !showResults" v-model:choices="tableFilter.filters" :links="operationStore.currentOperation.chain" :count="filteredChain.length")

//- Table
.table-container(v-if="operationStore.currentOperation" v-show="!showResults")
  table.table.is-dense.is-fullwidth.is-narrow.is-striped#link-table
      thead
          tr
            th
              div.is-flex.is-flex-direction-row.is-align-items-center.gap-5(v-pressable @click="handleTableSort('decide')" :style="{ cursor: 'pointer', width: 'fit-content' }")
                span Time Ran 
                div.is-flex.is-flex-direction-column.is-justify-content-center
                  span.icon.m-n5(:style="{ color: getSortIconColor('decide', 'up') }")
                    font-awesome-icon(icon="fas fa-angle-up")
                  span.icon(:style="{ color: getSortIconColor('decide', 'down') }")
                    font-awesome-icon(icon="fas fa-angle-down")
            th
              div.is-flex.is-flex-direction-row.is-align-items-center.gap-5(v-pressable @click="handleTableSort('status')" :style="{ cursor: 'pointer', width: 'fit-content' }")
                span Status
                div.is-flex.is-flex-direction-column.is-justify-content-center
                  span.icon.m-n5(:style="{ color: getSortIconColor('status', 'up') }")
                    font-awesome-icon(icon="fas fa-angle-up")
                  span.icon(:style="{ color: getSortIconColor('status', 'down') }")
                    font-awesome-icon(icon="fas fa-angle-down")
            th
              div.is-flex.is-flex-direction-row.is-align-items-center.gap-5(v-pressable @click="handleTableSort('abilityName')" :style="{ cursor: 'pointer', width: 'fit-content' }")
                span Ability Name
                div.is-flex.is-flex-direction-column.is-justify-content-center
                  span.icon.m-n5(:style="{ color: getSortIconColor('abilityName', 'up') }")
                    font-awesome-icon(icon="fas fa-angle-up")
                  span.icon(:style="{ color: getSortIconColor('abilityName', 'down') }")
                    font-awesome-icon(icon="fas fa-angle-down")
            th
              div.is-flex.is-flex-direction-row.is-align-items-center.gap-5(v-pressable @click="handleTableSort('tactic')" :style="{ cursor: 'pointer', width: 'fit-content' }")
                span Tactic
                div.is-flex.is-flex-direction-column.is-justify-content-center
                  span.icon.m-n5(:style="{ color: getSortIconColor('tactic', 'up') }")
                    font-awesome-icon(icon="fas fa-angle-up")
                  span.icon(:style="{ color: getSortIconColor('tactic', 'down') }")
                    font-awesome-icon(icon="fas fa-angle-down")
            th
              div.is-flex.is-flex-direction-row.is-align-items-center.gap-5(v-pressable @click="handleTableSort('agent')" :style="{ cursor: 'pointer', width: 'fit-content' }")
                span Agent
                div.is-flex.is-flex-direction-column.is-justify-content-center
                  span.icon.m-n5(:style="{ color: getSortIconColor('agent', 'up') }")
                    font-awesome-icon(icon="fas fa-angle-up")
                  span.icon(:style="{ color: getSortIconColor('agent', 'down') }")
                    font-awesome-icon(icon="fas fa-angle-down")
            th
              div.is-flex.is-flex-direction-row.is-align-items-center.gap-5(v-pressable @click="handleTableSort('host')" :style="{ cursor: 'pointer', width: 'fit-content' }")
                span Host
                div.is-flex.is-flex-direction-column.is-justify-content-center
                  span.icon.m-n5(:style="{ color: getSortIconColor('host', 'up') }")
                    font-awesome-icon(icon="fas fa-angle-up")
                  span.icon(:style="{ color: getSortIconColor('host', 'down') }")
                    font-awesome-icon(icon="fas fa-angle-down")
            th
              div.is-flex.is-flex-direction-row.is-align-items-center.gap-5(v-pressable @click="handleTableSort('pid')" :style="{ cursor: 'pointer', width: 'fit-content' }")
                span pid
                div.is-flex.is-flex-direction-column.is-justify-content-center
                  span.icon.m-n5(:style="{ color: getSortIconColor('pid', 'up') }")
                    font-awesome-icon(icon="fas fa-angle-up")
                  span.icon(:style="{ color: getSortIconColor('pid', 'down') }")
                    font-awesome-icon(icon="fas fa-angle-down")
            th
              div.is-flex.is-flex-direction-column.is-justify-content-center
                span.mt-2 Link Command 
            th
              div.is-flex.is-flex-direction-column.is-justify-content-center
                span.mt-2 Link Output 
            th
      tbody
          tr(v-for="(link, idx) in filteredChain" :key="link.id" :id="`link-${idx}`")
              td.is-whole {{ getReadableTime(link.decide) }}
              td.is-whole
                  .is-flex.is-align-items-center(style="border-bottom-width: 0px !important")
                      .link-status.mr-1(:style="{ color: getLinkStatus(link).color}") 
                      span(:style="{ color: getLinkStatus(link).color}") {{ getLinkStatus(link).text }}
              td.ability {{ link.ability.name }}
              td {{ link.ability.tactic }}
              td.paw {{ link.paw }}
              td.host {{ link.host }}
              td.is-whole {{ link.pid ? link.pid : "N/A" }}
              td.command
                  //- button.button(v-tooltip="b64DecodeUnicode(link.command)" @click="handleViewCommand(link)") View Command
                  .dropdown.link-menu(v-on="openWith(`command ${link.id}`)")
                      Dropdown(v-bind="BESIDE_THE_ROW" :shown="openMenu === `command ${link.id}`")
                          button.button(aria-haspopup="true")
                              span View Command
                              span.icon.is-small(v-if="link.cleanup != 0")
                                  font-awesome-icon(icon="fas fa-broom")
                          template(#popper)
                              CommandPopup(:link="link")
              td.output
                  //- button.button(v-if="link.output === 'True'" @click="handleViewOutput(link)") View Output
                  .dropdown.link-menu(v-if="link.output === 'True'" v-on="openWith(`output ${link.id}`)")
                      Dropdown(v-bind="BESIDE_THE_ROW" :shown="openMenu === `output ${link.id}`")
                          button.button(aria-haspopup="true" @click="handleViewOutput(link)") View Output
                          template(#popper)
                              OutputPopup(:link="link" :isShown="openMenu === `output ${link.id}`")
                  span(v-else) No output
              td(v-if="operationStore.currentOperation.state === 'running'")
                  a.icon(v-pressable aria-label="Re-run Link" @click="once(() => rerunLink(link), link.id)" v-tooltip="'Re-run Link'")
                      font-awesome-icon(icon="fas fa-redo")
          ManualCommand(v-if="modals.operations.showAddManualCommand")
                
//- Modals
CreateModal(:selectInterval="selectOperation")
DeleteModal
DetailsModal
DownloadModal
AgentDetailsModal
AddPotentialLinkModal(
    :active="showPotentialLinkModal" 
    :operation="operationStore.operations[operationStore.selectedOperationID]"
    :error="potentialLinkError"
    :isSending="isAddingPotentialLinks"
    @select="addPotentialLinks" 
    @close="showPotentialLinkModal = false")
OutputModal(v-if="selectedOutputLink" :link="selectedOutputLink")
</template>

<style>
.control-panel {
  position: sticky;
  top: calc(var(--size-bar) + 1rem);
  z-index: 10;
  border-radius: 8px;
  background-color: #383838;
  border: 1px solid #121212;
  box-shadow: 0 -2px 10px rgba(0, 0, 0, 1);
}

/* The buttons need more than a third of the row. The middle part stays in the middle as long as there is room, and what has no
   room goes to the next line. */
.columns.operations-header,
.control-panel > .columns {
  flex-wrap: wrap;
}
.columns.operations-header > .column,
.control-panel > .columns > .column {
  flex: 1 1 0;
  width: auto;
  min-width: max-content;
}
.columns.operations-header > .column:nth-child(2),
.control-panel > .columns > .column:nth-child(2) {
  flex: none;
}
/* Beside the name of an operation stand its decisions and its age */
.columns.operations-header .select {
  max-width: calc(var(--size-beside) + 4rem);
}

#link-table {
  border-radius: 10px;
  box-shadow: 0 -2px 10px rgba(0, 0, 0, 1);
}
/* Ten columns beside each other, also in the smallest window. Two of them have wide buttons, whose words stand on one line as
   long as there is room for all the others. */
#link-table .paw {
  max-width: calc(var(--size-col-dense) - 8px);
}
/* A long name leaves room for the buttons, also for those of a new command */
#link-table .host {
  max-width: calc(var(--size-col) - 36px);
}
#link-table .ability {
  max-width: calc(var(--size-col) - 4.4rem);
}
#link-table .command {
  width: 10em;
}
#link-table .output {
  width: 8em;
}
#link-table th,
#link-table td {
  padding-left: 0.25em;
  padding-right: 0.25em;
}
#link-table .link-menu .button {
  height: auto;
  padding-left: 0.5em;
  padding-right: 0.5em;
  white-space: normal;
}
#link-table .link-menu .button .icon {
  margin-right: 0;
}
#link-table .icon {
  width: 0.8rem;
}
#link-table .v-popper__popper .icon {
  width: 1.5rem;
}

.gap-5 {
  gap: 0.25rem;
}

.m-n5 {
  margin-bottom: -0.5rem;
}

.link-status {
  background-color: #242424;
  border: 0.2em solid;
  border-radius: 50%;
  height: 1em;
  width: 1em;
  z-index: 1;
}

/* More classes than the library has in its own rule */
.v-popper__popper.command-popup .v-popper__inner {
  background-color: #242424;
  border: 1px solid hsl(0deg, 0%, 71%);
  border-radius: 8px;
  color: inherit;
  max-height: var(--size-list);
  max-width: var(--size-window);
  overflow: auto;
  padding: 10px;
}
.v-popper__popper.command-popup .v-popper__arrow-container {
  display: none;
}

a.icon {
  text-decoration: none !important;
}

.table td {
  vertical-align: middle !important;
}

.highlight-link {
  border: 2px solid #8b00ff;
}
</style>
