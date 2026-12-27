<script setup>
import { ref, reactive, inject, watch } from "vue";
import { useAgentStore } from "../../stores/agentStore";
import { useAbilityStore } from "../../stores/abilityStore";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
import { storeToRefs } from "pinia";
import { describeError, showError } from "@/utils/errorUtil";
import { keepTyped, readAll, useFreshLists } from "@/utils/freshLists";
import { useDialog } from "@/utils/dialog";
import { useCloseQuestion } from "@/utils/question";

const $api = inject("$api");

const agentStore = useAgentStore();
const { agentConfig } = storeToRefs(agentStore);
const abilityStore = useAbilityStore();
const { abilities } = storeToRefs(abilityStore);
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);
const card = ref(null);
const isOpen = () => modals.value.agents.showConfig;
const closeOrAsk = useCloseQuestion(card, isOpen, () => { modals.value.agents.showConfig = false; });
useDialog(card, isOpen, closeOrAsk);

// A copy, so that "Close" leaves everything as it was
const config = ref({});
// As the server has sent it last
let received = {};
const isSaving = ref(false);

function fillIn(typed) {
    const sent = JSON.parse(JSON.stringify(agentConfig.value));
    config.value = keepTyped(typed, received, sent);
    received = JSON.parse(JSON.stringify(sent));
}
watch(() => modals.value.agents.showConfig, (isOpen) => { if (isOpen) fillIn(received); }, { immediate: true });
watch(agentConfig, () => fillIn(config.value));
useFreshLists(() => readAll(abilityStore.getAbilities($api), agentStore.getAgentConfig($api)), () => modals.value.agents.showConfig);

let isAddingBootstrapAbility = ref(false);
let isAddingDeadmanAbility = ref(false);
let abilitySearchQuery = ref("");
let abilitySearchResults = ref([]);

let validation = reactive({
    beaconTimer: "",
    watchdogTimer: "",
    untrustedTimer: "",
    implantName: ""
});

async function validateAndSave() {
    // Validate beacon timers
    if (config.value.sleep_min > config.value.sleep_max) {
        validation.beaconTimer = "Beacon min must be less than or equal to beacon max";
    } else if (config.value.sleep_min < 0) {
        validation.beaconTimer = "Beacon min must be greater than or equal to 0";
    } else if (config.value.sleep_max < 0) {
        validation.beaconTimer = "Beacon max must be greater than or equal to 0";
    } else if (!config.value.sleep_min || !config.value.sleep_max) {
        validation.beaconTimer = "Beacon min and max cannot be empty";
    } else if (![config.value.sleep_min, config.value.sleep_max].every(Number.isInteger)) {
        validation.beaconTimer = "Beacon min and max must be whole numbers";
    } else {
        validation.beaconTimer = "";
    }
    // Validate watchdog
    if ((config.value.watchdog !== 0 && !config.value.watchdog) || config.value.watchdog < 0) {
        validation.watchdogTimer = "Watchdog timer must be greater than or equal to 0";
    } else if (!Number.isInteger(config.value.watchdog)) {
        validation.watchdogTimer = "Watchdog timer must be a whole number";
    } else {
        validation.watchdogTimer = "";
    }
    // Validate untrusted
    if ((config.value.untrusted_timer !== 0 && !config.value.untrusted_timer) || config.value.untrusted_timer < 0) {
        validation.untrustedTimer = "Untrusted timer must be greater than or equal to 0";
    } else if (!Number.isInteger(config.value.untrusted_timer)) {
        validation.untrustedTimer = "Untrusted timer must be a whole number";
    } else {
        validation.untrustedTimer = "";
    }
    // Implant name
    if (!config.value.implant_name) {
        validation.implantName = "Implant name cannot be empty";
    } else {
        validation.implantName = "";
    }

    // If there are no errors in inputs, save
    if (!validation.beaconTimer && !validation.watchdogTimer && !validation.untrustedTimer && !validation.implantName) {
        if (isSaving.value) return;
        isSaving.value = true;
        try {
            await agentStore.saveConfig($api, config.value);
            modals.value.agents.showConfig = false;
        } catch(error) {
            // The window stays open with everything that was typed
            console.error("Error saving the agent configuration", error);
            showError(`The configuration was not saved. ${describeError(error)}`);
        }
        isSaving.value = false;
    }
}

function getAbilityName(id) {
    let ability = abilities.value.find((ab) => ab.ability_id === id);
    return (id && abilities.value.length && ability) ? ability.name : '[unknown]';
}

function searchAbilitiesByName(searchTerm, limit = 10) {
    if (!searchTerm) return [];
    if (searchTerm.includes('"') || searchTerm.includes("'")){
        let newSearchTerm = searchTerm.replace(/"/g, '').replace(/'/g, '')
        return abilities.value
        .filter((ability) => ability.name.toLowerCase().startsWith(newSearchTerm.toLowerCase()))
        .splice(0, limit);
    } else{
        return abilities.value
        .filter((ability) => ability.name.toLowerCase().includes(searchTerm.toLowerCase()))
        .splice(0, limit);
    }
}

function addBootstrapAbility(id) {
    config.value.bootstrap_abilities.push(id);
    abilitySearchQuery.value = "";
    abilitySearchResults.value = [];
    isAddingBootstrapAbility.value = false;
}

function addDeadmanAbility(id) {
    if (!config.value.deadman_abilities) {
        config.value.deadman_abilities = [];
    }
    config.value.deadman_abilities.push(id);
    abilitySearchQuery.value = "";
    abilitySearchResults.value = [];
    isAddingDeadmanAbility.value = false;
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.agents.showConfig }")
    .modal-background(@click="modals.agents.showConfig = false")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="agent-configuration-title")
        header.modal-card-head 
            p#agent-configuration-title.modal-card-title Agent Configuration
        .modal-card-body 
            table
                tbody
                    tr
                        th Beacon Timers (sec)
                        td
                            .is-flex.is-align-items-center 
                                label.mr-3 min
                                input.input.mr-4(v-model="config.sleep_min" type="number" placeholder="30" min="0" :max="config.sleep_max" :class="{ 'is-danger': validation.beaconTimer }")
                                label.mr-3 max
                                input.input(v-model="config.sleep_max" type="number" placeholder="60" :min="config.sleep_min" :class="{ 'is-danger': validation.beaconTimer }")
                            p.help.has-text-danger(v-if="validation.beaconTimer") {{ validation.beaconTimer }}
                    tr
                        th Watchdog Timer (sec)
                        td
                            input.input(v-model="config.watchdog" type="number" placeholder="0" min="0" :class="{ 'is-danger': validation.watchdogTimer }")
                            p.help.has-text-danger(v-if="validation.watchdogTimer") {{ validation.watchdogTimer }}
                    tr
                        th Untrusted Timer (sec) *
                        td
                            input.input(v-model="config.untrusted_timer" type="number" placeholder="90" min="0" :class="{ 'is-danger': validation.untrustedTimer }")
                            p.help.has-text-danger(v-if="validation.untrustedTimer") {{ validation.untrustedTimer }}
                    tr
                        th Implant Name
                        td
                            input.input(v-model="config.implant_name" type="text" placeholder="splunkd" :class="{ 'is-danger': validation.implantName }")
                            p.help.has-text-danger(v-if="validation.implantName") {{ validation.implantName }}
                    tr
                        th Bootstrap Abilities 
                                    img(src="../../assets/img/info-icon.png" alt="info-icon" title="For exact search start your search query with \"")
                        td
                            .field.is-grouped.is-grouped-multiline
                                .control(v-for="(abilityId, index) of config.bootstrap_abilities")
                                    .tags.has-addons.is-flex-wrap-nowrap.is-align-items-stretch
                                        a.tag.is-value.is-info {{ getAbilityName(abilityId) }}
                                        a.tag.is-delete(v-pressable aria-label="Remove" @click="config.bootstrap_abilities.splice(index, 1)")
                                .control 
                                    .tag.p-0
                                        a.tag.is-primary(v-pressable aria-expanded="false" v-if="!isAddingBootstrapAbility" @click="isAddingBootstrapAbility = true; isAddingDeadmanAbility = false;")
                                            span.icon 
                                                font-awesome-icon(icon="fas fa-plus")
                            .field.has-addons(v-if="isAddingBootstrapAbility")
                                .control.is-expanded.auto-complete()
                                    input.input(v-model="abilitySearchQuery" placeholder="Search for an ability..." @keyup="abilitySearchResults = searchAbilitiesByName(abilitySearchQuery)")
                                    .search-results.is-size-7(v-if="abilitySearchResults")
                                        p(v-pressable v-for="result of abilitySearchResults" :key="result.ability_id" @click="addBootstrapAbility(result.ability_id)") {{ result.name }}
                                .control 
                                    a.button(v-pressable aria-expanded="true" @click="isAddingBootstrapAbility = false") Cancel
                    tr
                        th Deadman Abilities
                            img(src="../../assets/img/info-icon.png" alt="info-icon" title="For exact search start your search query with \"")
                        td
                            .field.is-grouped.is-grouped-multiline
                                .control(v-for="(abilityId, index) of config.deadman_abilities")
                                    .tags.has-addons.is-flex-wrap-nowrap.is-align-items-stretch
                                        a.tag.is-value.is-info {{ getAbilityName(abilityId) }}
                                        a.tag.is-delete(v-pressable aria-label="Remove" @click="config.deadman_abilities.splice(index, 1)")
                                .control 
                                    .tag.p-0
                                        a.tag.is-primary(v-pressable aria-expanded="false" v-if="!isAddingDeadmanAbility" @click="isAddingDeadmanAbility = true; isAddingBootstrapAbility = false;")
                                            span.icon 
                                                font-awesome-icon(icon="fas fa-plus")
                            .field.has-addons(v-if="isAddingDeadmanAbility")
                                .control.is-expanded.auto-complete()
                                    input.input(v-model="abilitySearchQuery" placeholder="Search for an ability..." @keyup="abilitySearchResults = searchAbilitiesByName(abilitySearchQuery)")
                                    .search-results.is-size-7(v-if="abilitySearchResults")
                                        p(v-pressable v-for="result of abilitySearchResults" :key="result.ability_id" @click="addDeadmanAbility(result.ability_id)") {{ result.name }}
                                .control 
                                    a.button(v-pressable aria-expanded="true" @click="isAddingDeadmanAbility = false") Cancel
            p.help * A global setting that will effect any new or existing agents.
        footer.modal-card-foot.is-flex.is-justify-content-flex-end 
            button.button(@click="modals.agents.showConfig = false") Close
            button.button.is-primary(@click="validateAndSave()")
                span.icon 
                    font-awesome-icon(icon="fas fa-save") 
                span Save
</template>

<style scoped>
table {
    border-collapse: separate;
    border-spacing: 0.6em;
    width: 100%;
}
/* The names on one line beside their fields, which get the rest */
th {
    vertical-align: top;
    white-space: nowrap;
}
td {
    max-width: none;
    min-width: var(--size-field);
    overflow-wrap: anywhere;
    width: 100%;
}
/* The cross stays beside a long name */
.tag.is-delete {
    flex: none;
    height: auto;
}
th img {
    margin-left: 0.5em;
    vertical-align: middle;
    width: 1.5em;
}

.auto-complete:active .search-results, .auto-complete:focus-within .search-results {
    border-top: 1px solid #363636 !important;
    border: 1px solid var(--primary-color);
}

.search-results {
    overflow-y: scroll;
    max-height: var(--size-list);
    background-color: #262626;
    position: absolute;
    z-index: 5;
    width: 100%;
    border-top: none;
    margin-top: -2px;
    border-radius: 0;
}
.search-results p {
    margin-bottom: 0 !important;
    padding: 5px;
    cursor: pointer !important;
}
.search-results p:hover {
    background-color: #484848;
}
</style>
