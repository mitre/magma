import { defineStore } from "pinia";
import { describeError, showError } from "@/utils/errorUtil";
import { noteRequest, showNow, takeOver } from "@/utils/liveUpdates";
import { makeTurns, serverList } from "@/utils/serverList";

const agents = serverList("agents", ({ paw }) => paw, "agents");
const takeConfigTurn = makeTurns();

// Sort agents so most recently seen is the first index. Those that were seen in the same second have an order too, so that
// their rows do not change places.
const sort = (list) => list.sort((a, b) => new Date(b.last_seen).getTime() - new Date(a.last_seen).getTime() || (a.paw < b.paw ? -1 : 1));

export const useAgentStore = defineStore("agentStore", {
    state: () => {
        return {
            agents: [],
            agentConfig: {},
            selectedAgent: {},
        };
    },

    getters: {
        agentGroups: (state) => [...new Set(state.agents.map((agent) => agent.group))],
    },

    actions: {
        // `options` of the request, `reading` as for read() of a serverList()
        async getAgents($api, options, reading) {
            const askAgain = noteRequest("agents");
            await agents.read(this, () => $api.get("/api/v2/agents", options), reading);
            sort(this.agents);
            askAgain();
        },
        async getAgent($api, paw, options) {
            const askAgain = noteRequest("agents");
            await agents.readOne(this, paw, () => $api.get(`/api/v2/agents/${encodeURIComponent(paw)}`, options));
            askAgain();
        },
        // Keeps the list as it is when the agents are in order
        sortAgents() {
            const sorted = sort([...this.agents]);
            if (sorted.some((agent, index) => agent !== this.agents[index])) this.agents = sorted;
        },
        // Takes over an answer of /api/v2/changes. Returns the paws of the agents that are not here. Each one stays in its place,
        // and a new one comes to the end: the page sorts them.
        applyChanges({ agents: changed, ids }) {
            const paws = ids && [...new Set([...this.agents.map(({ paw }) => paw), ...ids.agents])].filter((paw) => ids.agents.includes(paw));
            const all = takeOver(this.agents, changed, "paw", paws);
            if (all !== this.agents) this.agents = all;
            return ids ? ids.agents.filter((paw) => !all.some((agent) => agent.paw === paw)) : [];
        },
        async getAgentConfig($api) {
            const isLast = takeConfigTurn();
            try {
                const response = await $api.get("/api/v2/config/agents");
                if (isLast()) this.agentConfig = response.data;
            } catch(error) {
                console.error("Error fetching the agent configuration", error);
                showError(`The agent configuration could not be read. ${describeError(error)}`);
            }
        },
        // Throws the error of the request, the caller shows it
        async saveConfig($api, { deployments, ...config }) {
            const response = await $api.patch("/api/v2/config/agents", config);
            takeConfigTurn();
            Object.assign(this.agentConfig, config);
            return response.data;
        },
        async saveSelectedAgent($api) {
            try {
                let subset = (({group, trusted, sleep_min, sleep_max, watchdog, pending_contact}) => ({group, trusted, sleep_min, sleep_max, watchdog, pending_contact}))(this.selectedAgent);
                const response = await $api.patch(`/api/v2/agents/${this.selectedAgent.paw}`, subset);
                showNow();
                return response.data;
            } catch(error) {
                throw error;
            }
        },
        async deleteAgent($api, agentPaw) {
            try {
                const response = await $api.delete(`/api/v2/agents/${agentPaw}`);
                agents.drop(this, agentPaw);
                showNow();
                return response.data;
            } catch(error) {
                throw error;
            }
        },
        async killAgent($api, agentPaw) {
            try {
                const response = await $api.post(`/api/v2/agents/kill/${agentPaw}`);
                showNow();
                return response.data;
            } catch(error) {
                throw error;
            }
        },
    },
});
