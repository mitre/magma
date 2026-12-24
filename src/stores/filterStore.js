import { defineStore } from "pinia";

export const useFilterStore = defineStore("filterStore", {
  state: () => ({
    // By page or window: what its list was shortened with
    filters: {},
  }),
});
