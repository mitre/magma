import { defineStore } from "pinia";
import { describeError } from "@/utils/errorUtil";
import { findDefault } from "@/utils/objective";

const PROBLEMS = {
    403: "You cannot see this objective.",
    404: "This objective does not exist. Operations with this profile do not start.",
};

export const useObjectiveStore = defineStore("objectiveStore", {
    state: () => ({
        objectives: [],
        // Why an objective is not in the list: { id: text }
        problems: {},
        // Why the list could not be read, if so
        objectivesError: null,
    }),
    getters: {
        // The server uses it for a profile without an objective
        defaultObjective: (state) => findDefault(state.objectives),
        knowsLimits: (state) => state.objectives.some((objective) => "limits" in objective),
    },
    actions: {
        async getObjectives($api) {
            try {
                const response = await $api.get("/api/v2/objectives")
                this.objectives = response.data
                this.objectivesError = null
            } catch(error) {
                console.error("Error fetching objectives", error)
                this.objectivesError = error
            }
        },
        // For an objective that is not in the list
        async findProblem($api, id) {
            try {
                const response = await $api.get(`/api/v2/objectives/${encodeURIComponent(id)}`)
                this.keepObjective(response.data)
            } catch(error) {
                this.problems[id] = PROBLEMS[error.response?.status] ?? `The objective cannot be shown. ${describeError(error)}`
            }
        },
        // Throws the error of the request, the caller shows it
        async saveObjective($api, objective) {
            const response = objective.id
                ? await $api.put(`/api/v2/objectives/${encodeURIComponent(objective.id)}`, objective)
                : await $api.post("/api/v2/objectives", objective)
            this.keepObjective(response.data)
            return response.data
        },
        keepObjective(objective) {
            const index = this.objectives.findIndex(({ id }) => id === objective.id)
            if (index < 0) this.objectives.push(objective)
            else this.objectives[index] = objective
        },
    },
});
