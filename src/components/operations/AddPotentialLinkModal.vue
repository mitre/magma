 <script setup>
import { inject, nextTick, ref, computed, watch } from "vue";
import { toast } from 'bulma-toast'

import CodeEditor from "@/components/core/CodeEditor.vue";
import { useOperationStore } from '@/stores/operationStore';
import { useAgentStore } from "@/stores/agentStore";
import { useAbilityStore } from "@/stores/abilityStore";
import { useFilters } from "@/utils/keptFilters";
import { readAll, useFreshLists } from "@/utils/freshLists";
import { cartesian } from "@/utils/utils";
import { useDialog } from "@/utils/dialog";
import { useCloseQuestion } from "@/utils/question";

const props = defineProps({ 
    active: Boolean,
    operation: Object,
    agent: Object,
    // Why the server did not take the links
    error: { type: String, default: "" },
    isSending: { type: Boolean, default: false }
});
const emit = defineEmits(['select', 'close']);
const card = ref(null);
const title = ref(null);

const $api = inject("$api");

const operationStore = useOperationStore();
const agentStore = useAgentStore();
const abilityStore = useAbilityStore();

let selectedPotentialLink = ref({});
// The list keeps its search, but the command of a chosen link would be lost
useDialog(card, () => props.active, useCloseQuestion(card, () => Boolean(selectedPotentialLink.value.name), () => emit("close")));
// The agent and the executor of this link, also when the list of agents changes in the meantime
let selectedTarget = ref({});
let selectedPotentialLinkFacts = ref({});
let potentialLinkCommand = ref("");
let potentialLinkFields = ref([]);
const filters = useFilters("potential links", {
    searchQuery: "",
    tactic: "",
    technique: "",
    executor: "",
    paw: "",
    // Somebody has chosen the agent, it is not the one that the window begins with
    isAgentChosen: false
});

const canSelectAgent = computed(() => !props.agent || !props.agent.paw);
const agent = computed(() => (canSelectAgent.value ? agentStore.agents.find(({ paw }) => paw === filters.paw) : props.agent));

const filteredAbilities = computed(() => {
    return abilityStore.abilities.filter((ability) => (
        (ability.name.toLowerCase().includes(filters.searchQuery.toLowerCase()))
        && (!filters.tactic || ability.tactic === filters.tactic)
        && (!filters.technique || `${ability.technique_id} | ${ability.technique_name}` === filters.technique)
        && (!filters.executor || ability.executors.some((ex) => ex.platform === agent.value?.platform && filters.executor === ex.name))
    ));
});

const potentialLinksToAdd = computed(() => {
    let links = [];    
    let combinations = [];

    Object.keys(selectedPotentialLinkFacts.value).forEach((factName, i) => {
        combinations.push(selectedPotentialLinkFacts.value[factName].facts.filter((fact) => fact.selected).map((fact) => `${factName.length}|${factName}${fact.value}`));
        if (selectedPotentialLinkFacts.value[factName].customValue) {
            combinations[i].push(`${factName.length}|${factName}${selectedPotentialLinkFacts.value[factName].customValue}`);
        }
    });
    combinations = cartesian(combinations);
    const { paw, executor } = selectedTarget.value;

    if (!combinations.length) {
        links.push({
            ability: selectedPotentialLink.value,
            paw,
            executor: {
                ...executor,
                command: potentialLinkCommand.value
            }
        });
        return links;
    }

    combinations.forEach((factGroup) => {
        let command = potentialLinkCommand.value;
        factGroup.forEach((fact) => {
            let factNameLength = fact.split('|', 1)[0], restOfFact = fact.slice(1+factNameLength.length);
            command = command.replaceAll(`#{${restOfFact.slice(0, parseInt(factNameLength))}}`, () => restOfFact.slice(parseInt(factNameLength)));
        });

        links.push({
            ability: selectedPotentialLink.value,
            paw,
            facts: factGroup.map((fact) => { 
                let split = fact.split('|');
                return { trait: split[0], value: '1' };
            }),
            executor: {
                ...executor,
                command: command
            }
        });
    });
    return links;
});

// A window that is opened again starts at the list. Else its button would add once more what the server has taken already.
watch(() => props.active, (isActive) => { if (!isActive) selectedPotentialLink.value = ""; });
// What was pressed goes away with its step. The keyboard goes on from the title
watch(() => selectedPotentialLink.value.name, async () => {
    await nextTick();
    if (props.active) title.value.focus();
});

// The command belongs to one agent. It waits while this one is not in the list, and goes to no other one.
const isTargetGone = computed(() => Boolean(selectedPotentialLink.value.name) && canSelectAgent.value && !agentStore.agents.some(({ paw }) => paw === selectedTarget.value.paw));

const operationSourceFacts = computed(() => props.operation?.source?.facts || []);

useFreshLists(async (isOpening) => {
    await readAll(agentStore.getAgents($api), abilityStore.getAbilities($api));
    // The agent of the last time may be gone, or be one with other executors
    if (isOpening && !agent.value) filters.paw = "";
    if (isOpening && !agent.value?.executors?.includes(filters.executor)) filters.executor = "";
    // The start values, but no other agent takes the place of one that somebody has chosen. Without an agent both fields stay on "Select ..."
    if (!filters.isAgentChosen) filters.paw ||= agentStore.agents[0]?.paw ?? "";
    filters.executor ||= agent.value?.executors?.[0] ?? "";
}, () => props.active);

const selectPotentialLink = async (link) => {
    const executor = link.executors.find((e) => filters.executor === e.name && agent.value?.platform === e.platform);
    if (!executor) {
        toast({
            message: "Select an agent and an executor first.",
            type: 'is-warning',
            dismissible: true,
            pauseOnHover: true,
            duration: 2000,
            position: "bottom-right",
        });
        return;
    }

    selectedPotentialLink.value = link;
    selectedTarget.value = { paw: agent.value.paw, executor };
    selectedPotentialLinkFacts.value = {};
    if (!selectedPotentialLink.value.ability_id) return;

    // Without a command the server makes one from the code of the executor
    potentialLinkCommand.value = executor.command ?? "";
    potentialLinkFields.value = [...new Set([...potentialLinkCommand.value.matchAll(/#{(.*?)}/gm)].map((field) => field[1]))];

    // Update collected facts
    await operationStore.getFacts($api);
    const facts = operationSourceFacts.value.concat(operationStore.facts);

    potentialLinkFields.value.forEach((field) => {
        selectedPotentialLinkFacts.value[field] = {
            customValue: "",
            facts: []
        };

        facts.filter((fact) => fact.name === field).forEach((fact) => {
            selectedPotentialLinkFacts.value[field].facts.push({
                value: fact.value,
                origin: fact.origin_type,
                selected: false
            });
        });
    });

    if (props.operation && props.operation.state === "paused") {
        toast({
            message: `Operation is paused. New links may not be added.`,
            type: 'is-warning',
            dismissible: true,
            pauseOnHover: true,
            duration: 2000,
            position: "bottom-right",
        });
    }
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': props.active }")
    .modal-background(@click="emit('close')")
    .modal-card.is-large(ref="card" role="dialog" aria-modal="true" aria-labelledby="potential-links-title")
        header.modal-card-head 
            p#potential-links-title.modal-card-title(ref="title" tabindex="-1") Add Potential Links
        .modal-card-body(v-if="!selectedPotentialLink.name")
            .field.is-horizontal
                .field-label.is-normal 
                    label.label Agent
                .field-body
                    .field
                        .control(v-if="canSelectAgent")
                            .select.is-fullwidth
                                select(v-model="filters.paw" @change="filters.isAgentChosen = true")
                                    option(disabled default value="") Select an agent
                                    option(v-for="agent in agentStore.agents" :key="agent.paw" :value="agent.paw") {{ agent.display_name }} - {{ agent.paw }}
                        .control(v-else)
                            p.pt-2 {{ props.agent.display_name }} - {{ props.agent.paw }}
            .field.is-horizontal
                .field-label.is-normal 
                    label.label Executor
                .field-body
                    .field
                        .control
                            .select.is-fullwidth
                                select(v-model="filters.executor")
                                    option(disabled default value="") Select an executor
                                    option(v-for="executor in agent?.executors ?? []" :key="executor" :value="executor") {{ executor }}
            .field.is-horizontal
                .field-label.is-normal 
                    label.label Search
                .field-body
                    .field
                        .control.is-expanded
                            input.input(v-model="filters.searchQuery" type="text" placeholder="Search for a link...")
            .field.is-horizontal
                .field-label.is-normal 
                    label.label Tactic
                .field-body
                    .field
                        .control
                            .select.is-fullwidth
                                select(v-model="filters.tactic")
                                    option(default value="") All tactics
                                    option(v-for="tactic in abilityStore.tactics" :key="tactic" :value="tactic") {{ tactic }}
            .field.is-horizontal
                .field-label.is-normal 
                    label.label Technique
                .field-body
                    .field
                        .control
                            .select.is-fullwidth
                                select(v-model="filters.technique")
                                    option(default value="") All techniques
                                    option(v-for="technique in abilityStore.techniques" :key="technique" :value="technique") {{ technique }}
            hr
            .is-flex.is-justify-content-space-between.content
                h3 Select a potential link
                h3.m-0 {{ `${filteredAbilities.length} available links` }}
            .abilities
                .box.m-0.p-3.ability(v-pressable v-for="ability in filteredAbilities" @click="selectPotentialLink(ability)")
                    .is-flex.is-flex-wrap-wrap.is-justify-content-space-between.is-align-items-center.mb-1
                        .is-flex
                            span.tag.is-value.is-small.mr-3 {{ ability.tactic }} 
                        p.help.mt-0 {{ ability.technique_id }} - {{ ability.technique_name }}
                    strong {{ ability.name }}
                    p.help.mb-0 {{ ability.description }}
        .modal-card-body(v-else)
            .content
                .is-flex.is-align-items-end.mb-2
                    h1.m-0 {{ `${selectedPotentialLink.name}` }}
                    p.ml-4 {{ ` ${selectedPotentialLink.technique_id} - ${selectedPotentialLink.technique_name}` }}
                p {{ `${selectedPotentialLink.description}` }}
            hr

            label.label.has-text-centered.mt-3 Link Command 
            CodeEditor(v-model="potentialLinkCommand" language="bash" line-numbers)
            p.help Editing the fact templates (<code>\#{...}</code>) may result in unexpected behavior.

            div(v-if="potentialLinkFields.length") 
                label.label.has-text-centered Fact Templates
                p.mb-2 This link needs facts in order to run properly. Select at least one value for each fact, and/or add a custom value.
                .block(v-for="factName in Object.keys(selectedPotentialLinkFacts)")
                    span.icon-text 
                        label.label.mb-0 {{ factName }}
                        span.icon.has-text-warning(
                            v-if="selectedPotentialLinkFacts[factName].facts.every((fact) => !fact.selected) && !selectedPotentialLinkFacts[factName].customValue"
                            v-tooltip="`There are currently empty fact templates. You can still add this link but it may not run properly.`")
                            font-awesome-icon(icon="fa-exclamation-triangle")
                    .control
                        input.input(v-model="selectedPotentialLinkFacts[factName].customValue" type="text" placeholder="Enter a custom value")
                    div(v-for="fact in selectedPotentialLinkFacts[factName].facts")
                        label.checkbox
                            input.mr-2(type="checkbox" v-model="fact.selected")
                            span.mr-2 {{ fact.value }}
                            span.tag.mr-2 {{ fact.origin }}
    
        div(role="alert")
            .notification.is-danger.is-radiusless(v-if="props.error") {{ props.error }}
            //- It can leave the list while the command is on the screen
            .notification.is-warning.is-radiusless(v-if="isTargetGone") The chosen agent is gone. Go back and select another one.
        footer.modal-card-foot
            button.button(@click="emit('close')") Cancel 
            button.button(v-if="selectedPotentialLink" @click="selectedPotentialLink = ''") Back
            button.button.is-primary.ml-auto(:disabled="props.isSending || !selectedPotentialLink.name || isTargetGone" @click="emit('select', potentialLinksToAdd)") Add {{ potentialLinksToAdd.length }} Potential Link{{ potentialLinksToAdd.length === 1 ? '' : 's' }}
            
</template>

<style scoped>
.content h1 {
  font-size: var(--size-letter-title);
}
/* As large as the words around it */
.help code {
  font-size: 1em;
}
/* As many beside each other as have room for a name */
.abilities {
    align-content: start;
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--size-beside)), 1fr));
}
/* A long name or value without spaces goes on in the next line */
.modal-card-body {
    overflow-wrap: anywhere;
}
.box.ability {
    position: relative;
    cursor: pointer;
    border: 1px solid transparent;
    background-color: #272727;
}
.box.ability:hover {
    border: 1px solid #474747;
}
</style>
