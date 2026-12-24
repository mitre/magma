import { defineStore } from "pinia";
import { makeTurns, serverList } from "@/utils/serverList";

const agents = serverList("agents", ({ paw }) => paw);
const takeConfigTurn = makeTurns();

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
        async getAgents($api) {
            await agents.read(this, () => $api.get("/api/v2/agents"));
            // Sort agents so most recently seen is the first index
            this.agents.sort((a, b) => new Date(b.last_seen).getTime() - new Date(a.last_seen).getTime());
        },
        async getAgentConfig($api) {
            const isLast = takeConfigTurn();
            const response = await $api.get("/api/v2/config/agents");
            if (isLast()) this.agentConfig = response.data;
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
                return response.data;
            } catch(error) {
                throw error;
            }
        },
        async deleteAgent($api, agentPaw) {
            try {
                const response = await $api.delete(`/api/v2/agents/${agentPaw}`);
                agents.drop(this, agentPaw);
                return response.data;
            } catch(error) {
                throw error;
            }
        },
        async killAgent($api, agentPaw) {
            try {
                const response = await $api.post(`/api/v2/agents/kill/${agentPaw}`);
                return response.data;
            } catch(error) {
                throw error;
            }
        },
    },
});
