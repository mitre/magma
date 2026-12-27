import { defineStore } from "pinia";
import { serverList } from "@/utils/serverList";

const schedules = serverList("schedules", ({ id }) => id, "schedules");

export const useScheduleStore = defineStore("scheduleStore", {
  state: () => {
    return {
      schedules: {},
      selectedScheduleID: "",
    };
  },
  getters: {
    currentSchedule(state) {
      return state.schedules[state.selectedScheduleID];
    },
  },
  actions: {
    async getSchedules($api) {
      try {
        // TODO: Sort schedules
        // One that is open in the window stays until it is closed
        await schedules.read(this, () => $api.get("/api/v2/schedules"), { stays: (id) => id === this.selectedScheduleID });
      } catch (error) {
        console.error("Error fetching schedules", error);
      }
    },
    async createSchedule($api, schedule) {
      try {
        const response = await $api.post("/api/v2/schedules", schedule);
        schedules.keep(this, response.data);
        this.selectedScheduleID = response.data.id;
      } catch (error) {
        console.error("Error creating schedule", error);
        throw error;
      }
    },
    async deleteSchedule($api, scheduleID) {
      try {
        await $api.delete(`/api/v2/schedules/${scheduleID}`);
        this.selectedScheduleID = "";
        schedules.drop(this, scheduleID);
        this.getSchedules($api);
      } catch (error) {
        console.error("Error deleting schedule", error);
        throw error;
      }
    },
    async updateSchedule($api, newSchedule) {
      try {
        await $api.put(`/api/v2/schedules/${this.selectedScheduleID}`, newSchedule);
        this.getSchedules($api);
      } catch (error) {
        console.error("Error updating schedule", error);
        throw error;
      }
    },
  },
});
