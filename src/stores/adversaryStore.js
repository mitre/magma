import { defineStore } from "pinia";
import { useAbilityStore as abilityStore } from "./abilityStore";
import { readSteps, toSteps, writeSteps } from "@/utils/profileSteps";

export const useAdversaryStore = defineStore("adversaryStore", {
  state: () => {
    return {
      adversaries: [],
      // A copy, so that the list keeps what is on the server
      selectedAdversary: {},
      // Its steps, see profileSteps.js
      selectedAdversaryRows: [],
      savedProfile: "",
      // Why the list could not be read, if so
      adversariesError: null,
    };
  },
  getters: {
    selectedAdversarySteps: (state) => toSteps(state.selectedAdversaryRows),
    // The fields that the page can change
    editedProfile: ({ selectedAdversary, selectedAdversaryRows }) => ({
      name: selectedAdversary.name,
      description: selectedAdversary.description,
      objective: selectedAdversary.objective,
      atomic_ordering: writeSteps(selectedAdversaryRows),
    }),
    hasUnsavedChanges() {
      return JSON.stringify(this.editedProfile) !== this.savedProfile;
    },
  },
  actions: {
    async getAdversaries($api) {
      try {
        const response = await $api.get("/api/v2/adversaries");
        this.adversaries = response.data;
        this.adversariesError = null;
      } catch (error) {
        console.error("Error fetching adversaries", error);
        this.adversariesError = error;
      }
    },
    // Creating and saving throw the error of the request, the caller shows it
    async createAdversary($api, adversary = null) {
      const response = await $api.post(
        "/api/v2/adversaries",
        adversary || {
          name: "New adversary",
          description: "---",
          atomic_ordering: [],
        }
      );
      this.adversaries.push(response.data);
      this.adversaries.sort((a, b) => a.name > b.name);
      this.selectAdversary(response.data);
    },
    async saveSelectedAdversary($api) {
      const { adversary_id } = this.selectedAdversary;
      const profile = this.editedProfile;
      const response = await $api.patch(
        `/api/v2/adversaries/${adversary_id}`,
        profile
      );
      if (response.status != 200) {
        throw new Error(`The server answered with code ${response.status}.`);
      }
      const index = this.adversaries.findIndex(
        (adversary) => adversary.adversary_id === adversary_id
      );
      this.adversaries[index] = response.data;
      // The user may have opened another profile in the meantime
      if (this.selectedAdversary.adversary_id === adversary_id) {
        this.savedProfile = JSON.stringify(profile);
      }
    },
    async deleteAdversary($api) {
      try {
        const response = await $api.delete(
          `/api/v2/adversaries/${this.selectedAdversary.adversary_id}`
        );
        const index = this.adversaries.findIndex(
          (adversary) =>
            adversary.adversary_id === this.selectedAdversary.adversary_id
        );
        this.selectedAdversary = {};
        this.selectedAdversaryRows = [];
        this.adversaries.splice(index, 1);
      } catch (error) {
        console.error("Error deleting adversary", error);
      }
    },
    selectAdversary(adversary) {
      this.selectedAdversary = { ...adversary };
      this.selectedAdversaryRows = readSteps(
        adversary.atomic_ordering,
        abilityStore().abilities
      );
      this.savedProfile = JSON.stringify(this.editedProfile);
    },
    // After an ability was changed, created or deleted
    updateSelectedAdversaryAbilities() {
      this.selectedAdversaryRows = this.selectedAdversaryRows.map((row) => {
        const ability = abilityStore().abilities.find(
          (known) => known.ability_id === row.ability_id
        );
        return { ...row, ability, known: Boolean(ability) };
      });
    },
  },
});
