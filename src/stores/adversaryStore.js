import { defineStore } from "pinia";
import { useAbilityStore as abilityStore } from "./abilityStore";
import { nameRows, readSteps, toSteps, writeSteps } from "@/utils/profileSteps";
import { serverList } from "@/utils/serverList";
import { noWork, unsavedWork } from "@/utils/unsavedWork";

const adversaries = serverList("adversaries", ({ adversary_id }) => adversary_id, "adversaries");
const work = unsavedWork({
  fields: ["selectedAdversary", "selectedAdversaryRows"],
  idOf: ({ selectedAdversary }) => selectedAdversary.adversary_id,
  textOf: ({ editedProfile }) => JSON.stringify(editedProfile),
  // The rows stay, because somebody can have one of them in the form. Without an answer the page follows the list when it can
  settle(store, data) {
    if (data) store.sentProfile = JSON.stringify(data);
  },
});

export const useAdversaryStore = defineStore("adversaryStore", {
  state: () => {
    return {
      adversaries: [],
      // A copy, so that the list keeps what is on the server
      selectedAdversary: {},
      // Its steps, see profileSteps.js
      selectedAdversaryRows: [],
      ...noWork(),
      // The chosen profile as the server has sent it last, empty if the page has other changes than that one
      sentProfile: "",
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
    hasUnsavedChanges: work.isChanged,
  },
  actions: {
    async getAdversaries($api, options) {
      try {
        await adversaries.read(this, () => $api.get("/api/v2/adversaries"), options);
        this.adversariesError = null;
      } catch (error) {
        console.error("Error fetching adversaries", error);
        this.adversariesError = error;
      }
    },
    // Creating and saving throw the error of the request, the caller shows it
    async createAdversary($api, adversary = null) {
      const forgetOld = work.startNew(this);
      const response = await $api.post(
        "/api/v2/adversaries",
        adversary || {
          name: "New adversary",
          description: "---",
          atomic_ordering: [],
        }
      );
      forgetOld(response.data.adversary_id);
      adversaries.keep(this, response.data);
      this.adversaries.sort((a, b) => a.name > b.name);
      this.selectAdversary(response.data);
    },
    async saveSelectedAdversary($api) {
      const { adversary_id } = this.selectedAdversary;
      this.sentProfile = "";
      const send = async () => {
        const response = await $api.patch(`/api/v2/adversaries/${adversary_id}`, this.editedProfile);
        if (response.status != 200) throw new Error(`The server answered with code ${response.status}.`);
        return response;
      };
      await work.save(this, send, (data) => adversaries.keep(this, data));
    },
    async deleteAdversary($api) {
      try {
        const { adversary_id } = this.selectedAdversary;
        await $api.delete(`/api/v2/adversaries/${adversary_id}`);
        work.forget(this, adversary_id);
        // The user may have opened another profile in the meantime
        if (this.selectedAdversary.adversary_id === adversary_id) this.closeAdversary();
        adversaries.drop(this, adversary_id);
      } catch (error) {
        console.error("Error deleting adversary", error);
        throw error;
      }
    },
    selectAdversary(adversary, knownRows = []) {
      if (work.reopen(this, adversary.adversary_id)) {
        this.sentProfile = "";
        this.updateSelectedAdversaryAbilities();
        return;
      }
      this.selectedAdversary = JSON.parse(JSON.stringify(adversary));
      this.selectedAdversaryRows = readSteps(
        adversary.atomic_ordering,
        abilityStore().abilities,
        knownRows
      );
      this.savedText = JSON.stringify(this.editedProfile);
      this.sentProfile = JSON.stringify(adversary);
    },
    closeAdversary() {
      this.selectedAdversary = {};
      this.selectedAdversaryRows = [];
    },
    // After the list was read again: a profile without changes of this user follows it, so that saving it later does not undo
    // what somebody else has saved. A changed one stays as it is.
    followList() {
      const { adversary_id } = this.selectedAdversary;
      if (!adversary_id || this.hasUnsavedChanges) return;
      const adversary = this.adversaries.find((known) => known.adversary_id === adversary_id);
      if (!adversary) this.closeAdversary();
      else if (JSON.stringify(adversary) !== this.sentProfile) this.selectAdversary(adversary, this.selectedAdversaryRows);
    },
    // After an ability was changed, created or deleted
    updateSelectedAdversaryAbilities() {
      this.selectedAdversaryRows = nameRows(this.selectedAdversaryRows, abilityStore().abilities);
    },
  },
});
