<script setup>
import { inject, reactive, ref } from "vue";
import { useAgentStore } from "../../stores/agentStore";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
import { storeToRefs } from "pinia";
import { tryChange, useOnce } from "@/utils/saving";
import { getAgentStatus } from "@/utils/agentUtil.js";
import { getSystemName } from "@/utils/abilityUtil";
import { useDialog } from "@/utils/dialog";
import { useCloseQuestion } from "@/utils/question";

const $api = inject("$api");
const { changeOnce } = useOnce();

const agentStore = useAgentStore();
const { selectedAgent } = storeToRefs(agentStore);
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);

let validation = reactive({
  group: "",
  beaconTimer: "",
  watchdogTimer: "",
});
let showDetails = ref(false);
let showActions = ref(false);

const card = ref(null);
const isOpen = () => modals.value.operations.showAgentDetails;
const closeOrAsk = useCloseQuestion(card, isOpen, () => { modals.value.operations.showAgentDetails = false; });
useDialog(card, isOpen, closeOrAsk);

async function saveAgent() {
  // Validate group
  if (!selectedAgent.value.group) {
    validation.group = "Group cannot be empty";
  } else {
    validation.group = "";
  }
  // Validate beacon timer
  if (selectedAgent.value.sleep_min > selectedAgent.value.sleep_max) {
    validation.beaconTimer =
      "Sleep min must be less than or equal to Sleep max";
  } else if (selectedAgent.value.sleep_min < 0) {
    validation.beaconTimer = "Sleep min must be greater than or equal to 0";
  } else if (selectedAgent.value.sleep_max < 0) {
    validation.beaconTimer = "Sleep max must be greater than or equal to 0";
  } else if (!selectedAgent.value.sleep_min || !selectedAgent.value.sleep_max) {
    validation.beaconTimer = "Sleep min and max cannot be empty";
  } else if (![selectedAgent.value.sleep_min, selectedAgent.value.sleep_max].every(Number.isInteger)) {
    validation.beaconTimer = "Sleep min and max must be whole numbers";
  } else {
    validation.beaconTimer = "";
  }
  // Validate watchdog
  if (
    (selectedAgent.value.watchdog !== 0 && !selectedAgent.value.watchdog) ||
    selectedAgent.value.watchdog < 0
  ) {
    validation.watchdogTimer =
      "Watchdog timer must be greater than or equal to 0";
  } else if (!Number.isInteger(selectedAgent.value.watchdog)) {
    validation.watchdogTimer = "Watchdog timer must be a whole number";
  } else {
    validation.watchdogTimer = "";
  }

  // If all inputs pass validation, save
  if (
    !validation.group &&
    !validation.beaconTimer &&
    !validation.watchdogTimer
  ) {
    if (await tryChange("agent", "saved", () => agentStore.saveSelectedAgent($api))) closeOrAsk.noteSaved();
  }
}

async function killAgent() {
  const { paw } = selectedAgent.value;
  const isKilled = await changeOnce("agent", "killed", () => agentStore.killAgent($api, paw), paw);
  // The window can show another agent by now
  if (isKilled && selectedAgent.value.paw === paw) modals.value.operations.showAgentDetails = false;
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.operations.showAgentDetails }")
    .modal-background(@click="modals.operations.showAgentDetails = false")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="operation-agent-details-title")
        header.modal-card-head 
            p#operation-agent-details-title.modal-card-title Agent Details
        .modal-card-body 
            p.has-text-weight-bold.has-text-centered.mb-3 Settings 
            table
                tbody
                    tr
                        th.has-text-right Contact
                        td
                            .select.control
                                select(v-model="selectedAgent.pending_contact")
                                    option(v-for="contact in selectedAgent.available_contacts" :key="contact" :value="contact") {{ contact }}
                    tr
                        th.has-text-right Group 
                        td
                            input.input(type="text" v-model="selectedAgent.group" :class="{ 'is-danger': validation.group }")
                            p.help.has-text-danger(v-if="validation.group") {{ validation.group }}
                    tr 
                        th.has-text-right Sleep Timer
                        td
                            .is-flex.is-align-items-center 
                                label.mr-3 min
                                input.input.mr-4(v-model="selectedAgent.sleep_min" type="number" placeholder="30" min="0" :max="selectedAgent.sleep_max" :class="{ 'is-danger': validation.beaconTimer }")
                                label.mr-3 max
                                input.input(v-model="selectedAgent.sleep_max" type="number" placeholder="60" :min="selectedAgent.sleep_min" :class="{ 'is-danger': validation.beaconTimer }")
                            p.help.has-text-danger(v-if="validation.beaconTimer") {{ validation.beaconTimer }}
                    tr
                        th.has-text-right Watchdog Timer
                        td
                            input.input(type="number" v-model="selectedAgent.watchdog" min="0" :class="{ 'is-danger': validation.watchdogTimer }")
                            p.help.has-text-danger(v-if="validation.watchdogTimer") {{ validation.watchdogTimer }}
            button.button.is-primary.is-fullwidth.mt-4(@click="saveAgent()") Save Settings
            hr
            button.accordion(type="button" :aria-expanded="showDetails" @click="showDetails = !showDetails") Agent Details
            .panel(:style="{ maxHeight: showDetails ? 'none' : '0px' }")
              table
                  tbody
                      tr
                          th.has-text-right Status
                          td 
                              span(:class="{ 'has-text-warning': getAgentStatus(selectedAgent) === 'dead', 'has-text-success': getAgentStatus(selectedAgent) === 'alive', 'has-text-info': getAgentStatus(selectedAgent) === 'pending kill' }") {{ getAgentStatus(selectedAgent) }}
                              span , 
                              span(:class="{ 'has-text-warning': !selectedAgent.trusted, 'has-text-success': selectedAgent.trusted }") {{ selectedAgent.trusted ? 'trusted' : 'untrusted' }}
                      tr
                          th.has-text-right Paw
                          td {{ selectedAgent.paw }}
                      tr
                          th.has-text-right Host
                          td {{ `${selectedAgent.host} (${selectedAgent.host_ip_addrs ? selectedAgent.host_ip_addrs.join(', ') : ''})` }}
                      tr(v-if="selectedAgent.display_name")
                          th.has-text-right Display Name
                          td {{ selectedAgent.display_name }}
                      tr
                          th.has-text-right Username
                          td {{ selectedAgent.username }}
                      tr
                          th.has-text-right Privilege
                          td {{ selectedAgent.privilege }}
                      tr
                          th.has-text-right Last Seen
                          td {{ new Date(selectedAgent.last_seen).toLocaleString() }}
                      tr
                          th.has-text-right Created
                          td {{ new Date(selectedAgent.created).toLocaleString() }}
                      tr
                          th.has-text-right Architecture
                          td {{ selectedAgent.architecture }}
                      tr
                          th.has-text-right Platform
                          td {{ getSystemName(selectedAgent.platform) }}
                      tr
                          th.has-text-right PID
                          td {{ selectedAgent.pid }}
                      tr
                          th.has-text-right PPID
                          td {{ selectedAgent.ppid }}
                      tr
                          th.has-text-right Executable Name
                          td {{ selectedAgent.exe_name }}
                      tr
                          th.has-text-right Location
                          td {{ selectedAgent.location }}
                      tr
                          th.has-text-right Executors
                          td {{ selectedAgent.executors ? selectedAgent.executors.join(", ") : '' }}
                      tr(v-if="selectedAgent.host_ip_addrs")
                          th.has-text-right Host IP Addresses
                          td {{ selectedAgent.host_ip_addrs ? selectedAgent.host_ip_addrs.join(", ") : '' }}
                      tr
                          th.has-text-right Peer-to-Peer Proxy Receivers
                          td {{ (selectedAgent.proxy_receivers && Object.keys(selectedAgent.proxy_receivers).length) ? Object.keys(selectedAgent.proxy_receivers) : 'No local P2P proxy receivers active.' }}
                      tr
                          th.has-text-right Peer-toPeer Proxy Chains
                          td {{ (selectedAgent.proxy_chain && selectedAgent.proxy_chain.length) ? selectedAgent.proxy_chain.join(', ') : 'Not using P2P agents to reach C2.' }}
        footer.modal-card-foot.is-flex.is-justify-content-flex-end 
            button.button(@click="modals.operations.showAgentDetails = false") Close
            button.button.is-danger.is-outlined(@click="killAgent()")
                span.icon 
                    font-awesome-icon(icon="fas fa-skull-crossbones") 
                span Kill Agent
</template>

<style scoped>
table {
  border-collapse: separate;
  border-spacing: 0.6em;
  width: 100%;
}
/* The names beside their values, which get the rest */
th {
  padding-right: 1em;
  vertical-align: top;
  width: var(--size-col);
}
td {
  max-width: none;
  min-width: var(--size-field);
  overflow-wrap: anywhere;
}
.accordion {
  background-color: hsl(0deg, 0%, 14%);
  color: #eee;
  cursor: pointer;
  padding: 18px;
  width: 100%;
  text-align: left;
  border: none;
  transition: 0.4s;
}
.panel {
  padding: 0 18px;
  background-color: hsl(0deg, 0%, 22%);
  overflow: hidden;
}
</style>
