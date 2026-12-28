<script setup>
import { inject, ref, watch } from "vue";
import { storeToRefs } from "pinia";

import { useAgentStore } from '@/stores/agentStore';
import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import DeployModal from '@/components/agents/DeployModal.vue';
import ConfigModal from '@/components/agents/ConfigModal.vue';
import DetailsModal from "@/components/agents/DetailsModal.vue";
import { useAuthStore } from "@/stores/authStore";
import { explainTeam, getAgentStatus } from "@/utils/agentUtil.js";
import { getSystemName } from "@/utils/abilityUtil";
import { useLiveUpdates } from "@/utils/liveUpdates";
import { tryChange, useOnce } from "@/utils/saving";

const $api = inject("$api");
const { once, changeOnce } = useOnce();

const agentStore = useAgentStore();
const { agents, selectedAgent } = storeToRefs(agentStore);
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);
const authStore = useAuthStore();

const liveProblem = useLiveUpdates({
    kind: "agents",
    load: (options) => agentStore.getAgents($api, options, { isSilent: true }),
    loadOne: (paw, options) => agentStore.getAgent($api, paw, options),
    apply: (changes) => agentStore.applyChanges(changes),
});
// Not while the mouse is in the table, so that a click does not hit the row of another agent that has just come there
const isPointing = ref(false);
watch([() => [...agents.value], isPointing], () => isPointing.value || agentStore.sortAgents());

const deleteAgent = (paw) => agentStore.deleteAgent($api, paw);
const removeAgent = ({ paw }) => changeOnce("agent", "removed", () => deleteAgent(paw), `removed ${paw}`);

// One message when some of them stay. `list` names them in it. An agent whose change is on its way is not asked for again.
function changeAll(chosen, list, done, change) {
    return tryChange(`whole list of ${list}`, done, async () => {
        const results = await Promise.allSettled(chosen.map(({ paw }) => once(() => change(paw), `${done} ${paw}`)));
        const failure = results.find(({ status }) => status === "rejected");
        if (failure) throw failure.reason;
    });
}

const removeDeadAgents = () => changeAll(agents.value.filter((agent) => getAgentStatus(agent) === "dead"), "dead agents", "removed", deleteAgent);
const removeAllAgents = () => changeAll(agents.value, "agents", "removed", deleteAgent);
const killAllAgents = () => changeAll(agents.value, "agents", "killed", (paw) => agentStore.killAgent($api, paw));
</script>

<template lang="pug">
//- Header
.content
    h2 Agents
    p You must deploy at least 1 agent in order to run an operation. Groups are collections of agents so hosts can be compromised simultaneously.
hr

//- Always there, so that a screen reader reads out what comes into it
div(role="status")
    p.mb-3.has-text-warning(v-if="liveProblem") {{ liveProblem }}

//- Button row
.columns.agents-header.mb-4
    .column.is-4.is-flex.buttons.mb-0
        button.button.is-primary.level-item(@click="modals.agents.showDeploy = true")
            span.icon
                font-awesome-icon(icon="fas fa-plus") 
            span Deploy an agent
        button.button.is-primary.level-item(@click="modals.agents.showConfig = true")
            span.icon
                font-awesome-icon(icon="fas fa-cog")
            span Configuration
    .column.is-4.is-flex.is-justify-content-center
        span.tag.is-medium.m-0.px-0
            span.mr-4.has-text-success 
                span.has-text-weight-bold.mr-3 {{ agents.filter((a) => getAgentStatus(a) === 'alive' || getAgentStatus(a) === 'pending kill').length }} alive
                span.has-text-weight-bold {{ agents.filter((a) => a.trusted).length }} trusted
            strong.mr-4 {{ agents.length }} agent{{ agents.length === 1 ? '' : 's' }}
            span.mr-4.has-text-warning 
                span.has-text-weight-bold.mr-3 {{ agents.filter((a) => getAgentStatus(a) === 'dead').length }} dead
                span.has-text-weight-bold {{ agents.filter((a) => !a.trusted).length }} untrusted
    .column.is-4.is-flex.is-justify-content-end
        .dropdown.is-right.is-hoverable
            .dropdown-trigger 
                button.button.is-primary(aria-haspopup="true" aria-controls="bulk-actions")
                    span Bulk Actions 
                    span.icon 
                        font-awesome-icon(icon="fas fa-angle-down" aria-hidden="true")
            .dropdown-menu(role="menu")
                .dropdown-content 
                    a.dropdown-item(v-pressable @click="removeDeadAgents()") Remove dead agents
                    a.dropdown-item(v-pressable @click="removeAllAgents()") Remove all agents 
                    a.dropdown-item(v-pressable @click="killAllAgents()") Kill all agents

//- Agents table
.table-container(v-if="agents.length")
    table.table.is-dense.is-striped.is-hoverable.is-fullwidth(@mouseenter="isPointing = true" @mouseleave="isPointing = false")
        thead
            tr
                th id (paw)
                th host 
                th group 
                th platform
                th contact
                th pid
                th privilege
                th status
                th last seen
                th
        tbody
            tr(v-pressable v-for="agent in agents" :key="agent.paw" @click="selectedAgent = { ...agent }; modals.agents.showDetails = true")
                td.paw {{ agent.paw }}
                td.host {{ agent.host }}
                td.group {{ agent.group }}
                td {{ getSystemName(agent.platform) }}
                td {{ agent.contact }}
                td.is-whole {{ agent.pid }}
                td {{ agent.privilege }}
                td.is-whole
                    span(:class="{ 'has-text-warning': getAgentStatus(agent) === 'dead', 'has-text-success': getAgentStatus(agent) === 'alive', 'has-text-info': getAgentStatus(agent) === 'pending kill' }") {{ getAgentStatus(agent) }}
                    span , 
                    span(:class="{ 'has-text-warning': !agent.trusted, 'has-text-success': agent.trusted }") {{ agent.trusted ? 'trusted' : 'untrusted' }}
                td.is-whole {{ new Date(agent.last_seen).toLocaleString() }}
                td.has-text-centered 
                    button.delete.is-white(@click.stop="removeAgent(agent)")
.has-text-centered.content(v-if="!agents.length")
    p No deployed agents
    p(v-if="!explainTeam(authStore.group)") Agents in another team's groups are not shown here.
p.has-text-centered(v-if="explainTeam(authStore.group)") {{ explainTeam(authStore.group) }}

//- Modals
DeployModal
ConfigModal
DetailsModal
</template>

<style scoped>
tr {
    cursor: pointer;
}

/* The buttons need more than a third of the row. The counts stay in the middle as long as there is room, and what has no room goes
   to the next line. */
.columns.agents-header {
    flex-wrap: wrap;
}
.columns.agents-header > .column {
    flex: 1 1 0;
    min-width: max-content;
    width: auto;
}
.columns.agents-header > .column:nth-child(2) {
    flex: none;
}

/* Ten columns beside each other, also in the smallest window, and the last one has the button */
.table th,
.table td {
    padding: 0.5em;
}
.paw {
    max-width: var(--size-col-dense);
}
.host,
.group {
    max-width: var(--size-col);
}
</style>
