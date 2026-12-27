import { defineStore } from "pinia";
import { serverList } from "@/utils/serverList";

const abilities = serverList("abilities", ({ ability_id }) => ability_id, "abilities");
const payloads = serverList("payloads", (name) => name, "payloads");

export const useAbilityStore = defineStore("abilityStore", {
    state: () => {
        return {
            abilities: [],
            payloads: [],
            // Why the list of abilities could not be read, if so
            abilitiesError: null,
        };
    },
    getters: {
        platforms: (state) => {
            let platforms = {};
            state.abilities.forEach((ability) => {
                ability.executors.forEach((executor) => {
                    if (!platforms[executor.platform]) {
                        platforms[executor.platform] = [executor.name];
                    } else if (!platforms[executor.platform].includes(executor.name)) {
                        platforms[executor.platform].push(executor.name);
                    }
                });
            });
            return platforms;
        },
        tactics: (state) => (
            [...new Set(state.abilities.map((ability) => ability.tactic))].sort()
        ),
        techniques: (state) => (
            [...new Set(state.abilities.map((ability) => `${ability.technique_id} | ${ability.technique_name}`))].sort()
        ),
        techniqueIds: (state) => (
            [...new Set(state.abilities.map((ability) => ability.technique_id))].sort()
        ),
        techniqueNames: (state) => (
            [...new Set(state.abilities.map((ability) => ability.technique_name))].sort()
        ),
        plugins: (state) => (
            [...new Set(state.abilities.map((ability) => ability.plugin))].sort()
        )
    },
    actions: {
        // `options` as for read() of a serverList(), here and in the stores of the profiles, objectives and fact sources
        async getAbilities($api, options) {
            try {
                await abilities.read(this, () => $api.get("/api/v2/abilities"), options);
                this.abilitiesError = null;
            } catch(error) {
                console.error("Error fetching abilities", error);
                this.abilitiesError = error;
            }
        },
        // Throws the error of the request, the caller shows it
        async saveAbility($api, ability, create) {
            if (create) {
                const response = await $api.post(`/api/v2/abilities`, ability);
                abilities.keep(this, response.data);
            } else {
                const response = await $api.patch(`/api/v2/abilities/${ability.ability_id}`, ability);
                abilities.keep(this, response.data);
            }
        },
        async deleteAbility($api, abilityId) {
            try {
                await $api.delete(`/api/v2/abilities/${abilityId}`);
                abilities.drop(this, abilityId);
            } catch(error) {
                console.error("Error deleting ability", error);
                throw error;
            }
        },
        // The server takes all abilities of the file or none
        async importAbilities($api, file) {
            const form = new FormData();
            form.append("file", file);
            try {
                return (await $api.post("/api/v2/abilities/upload", form)).data;
            } finally {
                // Also after an error, because the server can have done it all the same. Nobody waits for the list.
                this.getAbilities($api);
            }
        },
        async getPayloads($api, sort=false, excludePlugins=false, addPath=false) {
            try {
                await payloads.read(this, () => $api.get("/api/v2/payloads", {params: {sort: sort, exclude_plugins: excludePlugins, add_path: addPath}}));
            } catch(error) {
                console.error("Error fetching payloads", error);
            }
        },
        async savePayload($api, file, sort=false, addPath=false) {
            try {
                let formData = new FormData();
                formData.append("file", file);
                const response = await $api.post(`/api/v2/payloads`, formData, {
                    headers: {
                        'Content-Type': 'multipart/form-data'
                    }
                });
                let name = response.data["payloads"][0]
                if (addPath) {
                    name = "data/payloads/" + name;
                }
                const index = sort ?
                    this.payloads.findIndex((payload) => name.localeCompare(payload) < 0) : -1;
                payloads.keep(this, name, index === -1 ? undefined : index);
            } catch(error) {
                console.error("Error uploading payload.", error);
                throw error;
            }
        },
        async deletePayload($api, payloadName, addPath=false) {
            try {
                await $api.delete(`/api/v2/payloads/${payloadName}`);
                payloads.drop(this, this.payloads.find((payload) =>
                    (addPath ? payload.replace(/^data\/payloads\//, '') : payload) === payloadName));
            } catch(error) {
                console.error("Error deleting payload.", error);
                throw error;
            }
        },
    },
});
