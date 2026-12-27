<script setup>
import { computed, ref, inject } from "vue";
import { useAgentStore } from '../../stores/agentStore';
import { useAbilityStore } from '../../stores/abilityStore';
import { useAuthStore } from "../../stores/authStore";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
import { explainTeam } from "@/utils/agentUtil";
import { describeError, showError } from "@/utils/errorUtil";
import { readAll, useFreshLists } from "@/utils/freshLists";
import { getSystemName } from "@/utils/abilityUtil";
import { storeToRefs } from "pinia";
import { toast } from "bulma-toast";
import { useDialog } from "@/utils/dialog";

const $api = inject("$api");

const agentStore = useAgentStore();
const { agentConfig } = storeToRefs(agentStore);
const abilityStore = useAbilityStore();
const { abilities } = storeToRefs(abilityStore);
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);
const card = ref(null);
useDialog(card, () => modals.value.agents.showDeploy, () => { modals.value.agents.showDeploy = false; });

const authStore = useAuthStore();

const deployableAbilities = computed(() => (
    (agentConfig.value.deployments ?? []).map((id) => abilities.value.find(({ ability_id }) => ability_id === id)).filter(Boolean)
));
let selectedAbilityId = ref("");
let platforms = ref([]);
let selectedPlatform = ref("");
let deployCommands = ref([]);
let agentFieldConfig = ref({});
let agentFields = ref([]);
let filteredCommands = ref([]);

// What Go can build an agent for. It has no 386 for a Mac.
const architectureHint = computed(() => {
    if (selectedPlatform.value === "darwin") return "For example amd64 or arm64";
    if (selectedPlatform.value === "all") return "For example amd64 or arm64. 386 is only for Linux and Windows.";
    return "For example 386, amd64 or arm64";
});

useFreshLists(() => readAll(abilityStore.getAbilities($api), agentStore.getAgentConfig($api)), () => modals.value.agents.showDeploy);

async function selectDeployableAbility() {
    // The agent that is chosen right now. Its commands load over the network; another agent may be chosen before the
    // answer comes, or an earlier answer may arrive after a later one, so we remember which agent this request is for.
    const requestedAbilityId = selectedAbilityId.value;
    const { executors } = deployableAbilities.value.find(({ ability_id }) => ability_id === requestedAbilityId);
    platforms.value = [...new Set(executors.map((executor) => executor.platform))];
    if (!platforms.value.includes(selectedPlatform.value)) {
        selectedPlatform.value = "";
    }

    // Drop the commands of the agent chosen before, so none of them is shown while the new ones load.
    deployCommands.value = [];
    agentFieldConfig.value = {};
    agentFields.value = [];
    filteredCommands.value = [];

    try {
        const response = await $api.get(`/api/v2/deploy_commands/${requestedAbilityId}`);
        // A newer choice may have started while this answer was on its way, or this answer may be a late one: show it
        // only while its agent is still the chosen one.
        if (requestedAbilityId !== selectedAbilityId.value) return;
        deployCommands.value = response.data.abilities;
        agentFieldConfig.value = response.data.app_config;
        filterAbilityPlatforms();
    } catch(error) {
        console.error("Error loading the agent", error);
        showError(`The commands of this agent could not be read. ${describeError(error)}`);
    }
}

function filterAbilityPlatforms() {
    filteredCommands.value = (selectedPlatform.value === "all") ? deployCommands.value : deployCommands.value.filter((ability) => ability.platform === selectedPlatform.value);
    let fields = [];
    agentFields.value = [];
    filteredCommands.value.forEach((command) => {
        fields = fields.concat([...(command.command ?? "").matchAll(/#{(.*?)}/gm)].map((field) => field[1]));
        command.variations.forEach((variation) => {
            fields = fields.concat([...(variation.command ?? "").matchAll(/#{(.*?)}/gm)].map((field) => field[1]));
        })
    });
    fields = [...new Set(fields)];
    fields.forEach((field) => {
        agentFields.value.push({ name: field, value: agentFieldConfig.value.hasOwnProperty(field) ? agentFieldConfig.value[field] : "" });
    });
}

function changePlatform(platform) {
    selectedPlatform.value = platform;
    filterAbilityPlatforms();
}

// An ability can have code instead of a command
function getCommandField(command) {
    command ??= "";
    agentFields.value.forEach((field) => {
        command = command.replaceAll(`#{${field.name}}`, () => field.value);
    });
    return command;
}

function isSecureContext() {
    return window.isSecureContext;
}

function copyCommandToClipboard(command) {
    navigator.clipboard.writeText(command.replaceAll('\n', ''));
    toast({
        message: "Copied to clipboard",
        type: "is-success",
        position: "bottom-right",
        duration: 2000,
        dismissible: true,
        pauseOnHover: true,
    });
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.agents.showDeploy }")
    .modal-background(@click="modals.agents.showDeploy = false")
    .modal-card.is-medium(ref="card" role="dialog" aria-modal="true" aria-labelledby="deploy-agent-title")
        header.modal-card-head 
            p#deploy-agent-title.modal-card-title Deploy an agent 
        .modal-card-body 
            p.mb-4(v-if="explainTeam(authStore.group)") {{ explainTeam(authStore.group) }}
            form.has-text-centered(@submit.prevent)
                .field
                    label.label Agent 
                    .control 
                        .select 
                            select(v-model="selectedAbilityId" @change="selectDeployableAbility()")
                                option(disabled selected value="") Choose an agent 
                                option(v-for="ability in deployableAbilities" :key="ability.ability_id" :value="ability.ability_id") {{ `${ability.name} | ${ability.description}` }}
                .field(v-if="selectedAbilityId")
                    label.label Platform 
                    .control.is-flex.is-justify-content-center
                        .has-text-centered.platform(v-pressable v-if="selectedPlatform" :class="{ 'selected': selectedPlatform === 'all' }" @click="changePlatform('all')")
                            span.icon.is-large
                                font-awesome-icon(icon="far fa-circle").fa-2x
                            br
                            span all
                        .has-text-centered.platform(v-pressable v-if="platforms.includes('linux')" :class="{ 'selected': selectedPlatform === 'linux' }" @click="changePlatform('linux')")
                            span.icon.is-large
                                font-awesome-icon(icon="fab fa-linux").fa-2x
                            br
                            span {{ getSystemName('linux') }}
                        .has-text-centered.platform(v-pressable v-if="platforms.includes('windows')" :class="{ 'selected': selectedPlatform === 'windows' }" @click="changePlatform('windows')")
                            span.icon.is-large
                                font-awesome-icon(icon="fab fa-windows").fa-2x
                            br
                            span {{ getSystemName('windows') }}
                        .has-text-centered.platform(v-pressable v-if="platforms.includes('darwin')" :class="{ 'selected': selectedPlatform === 'darwin' }" @click="changePlatform('darwin')")
                            span.icon.is-large
                                font-awesome-icon(icon="fab fa-apple").fa-2x
                            br
                            span {{ getSystemName('darwin') }}
            form.mt-4(@submit.prevent)
                div(v-for="field in agentFields" :key="field.name")
                    .field.is-horizontal.mb-2
                        .field-label 
                            label.label {{ field.name }}
                        .field-body
                            .field.has-addons
                                .control.is-expanded
                                    input.input(type="text" v-model="field.value" v-tooltip="field.name === 'agents.architecture' ? architectureHint : ''")
                                .control 
                                    a.button.has-tooltip-arrow(v-pressable title="Reset to default" @click="field.value = agentFieldConfig[field.name]")
                                        span.icon
                                            font-awesome-icon(icon="fas fa-undo")
            hr(v-if="filteredCommands.length")
            .command-container.container(v-for="command in filteredCommands" :key="command.command")
                .tags.are-medium.has-addons.mb-0
                    span.tag.is-black
                        span.icon 
                            font-awesome-icon(v-if="command.platform === 'windows'" icon="fab fa-windows")
                            font-awesome-icon(v-if="command.platform === 'darwin'" icon="fab fa-apple")
                            font-awesome-icon(v-if="command.platform === 'linux'" icon="fab fa-linux")
                        span {{ getSystemName(command.platform) }}
                    span.tag {{ command.executor }}
                p.mb-3 {{ command.description }}
                .box.p-0
                    pre.m-0.pt-2.pb-0 {{ getCommandField(command.command) }}
                    a.button.is-outlined.is-fullwidth.cmd-copy-button(v-pressable v-if="isSecureContext()" @click="copyCommandToClipboard(getCommandField(command.command))")
                        span.icon 
                            font-awesome-icon(icon="far fa-copy").fa-lg
                        span Copy
                p.has-text-centered.mb-4(v-if="command.variations.length") 
                    strong Variations
                .content(v-for="variation in command.variations" :key="variation.command")
                    .tags.are-medium.has-addons.mb-0
                        span.tag.is-black
                            span.icon 
                                font-awesome-icon(v-if="command.platform === 'windows'" icon="fab fa-windows")
                                font-awesome-icon(v-if="command.platform === 'darwin'" icon="fab fa-apple")
                                font-awesome-icon(v-if="command.platform === 'linux'" icon="fab fa-linux")
                            span {{ getSystemName(command.platform) }}
                        span.tag {{ command.executor }}
                    p {{ variation.description }}
                    .box.p-0
                        pre.m-0.pt-2.pb-0 {{ getCommandField(variation.command) }}
                        a.button.is-outlined.is-fullwidth.cmd-copy-button(v-pressable v-if="isSecureContext()" @click="copyCommandToClipboard(getCommandField(variation.command))")
                            span.icon 
                                font-awesome-icon(icon="far fa-copy").fa-lg
                            span Copy
        footer.modal-card-foot.is-flex.is-justify-content-flex-end 
            button.button(@click="modals.agents.showDeploy = false") Close
    </template>

<style scoped>
/* The chosen agent stands there with its description */
.field .control .select {
    max-width: 100%;
}
pre {
    scrollbar-color: #3f3f3f #0000;
    scrollbar-width: thin;
    border-top-left-radius: 8px;
    border-top-right-radius: 8px;
}

.command-container {
    border-radius: 2px;
    margin: 30px;
}

.is-white {
    background-color: #636363;
}
.is-white:hover {
    background-color: #505050 !important;
}

.cmd-copy-button {
    border-top-left-radius: 0;
    border-top-right-radius: 0;
}

.platform {
    min-width: var(--size-field-small);
    border-radius: 4px;
    padding: 5px;
    margin: 5px;
    font-family: monospace;
    border: 1px solid transparent;
}
.platform:hover {
    background-color: #484848;
    cursor: pointer;
}
.platform.selected {
    border: 1px solid white;
}
</style>
