import { defineStore } from "pinia";
import { toCsv } from "../utils/csv";
import { serverList } from "../utils/serverList";
import { b64DecodeUnicode } from "../utils/utils";

const operations = serverList("operations", ({ id }) => id);

export const useOperationStore = defineStore("operationStore", {
  state: () => {
    return {
      operations: {},
      selectedOperationID: "",
      selectedLink: {},
      facts: {},
    };
  },
  getters: {
    currentOperation(state) {
      return state.operations[state.selectedOperationID];
    },
  },
  actions: {
    // `isArriving` when the page opens. Later the chosen operation stays on the page, also when somebody else has deleted it:
    // a command can be half typed there.
    async getOperations($api, isArriving = false) {
      try {
        // TODO: Sort operations
        await operations.read(this, () => $api.get("/api/v2/operations"), (id) => !isArriving && id === this.selectedOperationID);
        if (isArriving && !this.currentOperation) this.selectedOperationID = "";
      } catch (error) {
        console.error("Error fetching operations", error);
      }
    },
    async getOperation($api, operationID) {
        try {
          await operations.readOne(this, operationID, () => $api.get(`/api/v2/operations/${operationID}`));
        } catch (error) {
          console.error("Error fetching operations", error);
        }
      },
    // Throws the error of the request, the caller shows it
    async createOperation($api, operation) {
      const response = await $api.post("/api/v2/operations", operation);
      operations.keep(this, response.data);
      this.selectedOperationID = response.data.id;
    },
    async deleteOperation($api, operationID) {
      try {
        await $api.delete(`/api/v2/operations/${operationID}`);
        this.selectedOperationID = "";
        operations.drop(this, operationID);
        this.getOperations($api);
      } catch (error) {
        console.error("Error deleting operation", error);
        throw error;
      }
    },
    async updateOperationChain($api) {
      try {
        await operations.readOne(this, this.selectedOperationID, () => $api.get(`/api/v2/operations/${this.selectedOperationID}`));
      } catch (error) {
        console.error("Error updating operation chain", error);
      }
    },
    // Sends only this field, because the page may not know yet what the change before it has done
    async updateOperation($api, field, updateValue) {
      const operationID = this.selectedOperationID;
      try {
        await operations.readOne(this, operationID, () => $api.patch(`/api/v2/operations/${operationID}`, { [field]: updateValue }));
        this.getOperations($api);
      } catch (error) {
        console.error("Error updating operation", error);
        throw error;
      }
    },
    async rerunOperation($api) {
      let { id, start, state, chain, host_group, ...newOp } =
        this.operations[this.selectedOperationID];
      let dateMatches = newOp.name.match(
        /[(]\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.\d{1,3}Z[)]$/g
      );
      let stringToReplace =
        dateMatches && dateMatches.length
          ? dateMatches[dateMatches.length - 1]
          : "";
      let date = `(${new Date().toISOString()})`;
      newOp.name = stringToReplace
        ? newOp.name.replace(stringToReplace, () => date)
        : `${newOp.name} ${date}`;
      try {
        await this.createOperation($api, newOp);
        this.getOperations($api);
      } catch (error) {
        console.error("Error rerunning operation", error);
      }
    },
    isOperationRunning() {
      if (
        this.selectedOperationID === "" ||
        !this.operations[this.selectedOperationID]
      )
        return false;
      return !(
        this.operations[this.selectedOperationID].state === "finished" ||
        this.operations[this.selectedOperationID].state === "cleanup" ||
        this.operations[this.selectedOperationID].state === "out_of_time"
      );
    },
    async updateLink($api, status, command = null, currentLink) {
      const updatedLink = {
        ...currentLink,
        command: currentLink.command,
      };
      if (command) updatedLink.command = command;
      updatedLink.status = status;
      try {
        const response = await $api.patch(
          `/api/v2/operations/${this.selectedOperationID}/links/${currentLink.id}`,
          updatedLink
        );
        await this.getOperations($api);
        return response.data;
      } catch (error) {
        console.error("Error updating link state", error);
        throw error;
      }
    },
    // The server refuses a command when a limit is reached, for example. These three throw the error of the request, the
    // caller shows it.
    async addManualCommand($api, manualCommand) {
      const response = await $api.post(
        `/api/v2/operations/${this.selectedOperationID}/potential-links`,
        manualCommand
      );
      await this.getOperations($api);
      return response.data;
    },
    // Takes each link that the server has accepted off the list, so that the caller knows how many are left
    async addPotentialLinks($api, links) {
      // The user may choose another operation in the meantime
      const operationID = this.selectedOperationID;
      try {
        while (links.length) {
          await $api.post(
            `/api/v2/operations/${operationID}/potential-links`,
            links[0]
          );
          links.shift();
        }
      } finally {
        await this.getOperations($api);
      }
    },
    async rerunLink($api, link) {
      await $api.post(
        `/api/v2/operations/${this.selectedOperationID}/potential-links`,
        link
      );
      await this.getOperations($api);
    },
    async getFacts($api) {
      if (this.selectedOperationID === "") return;
      try {
        const response = await $api.get(
          `/api/v2/facts/${this.selectedOperationID}`
        );
        this.facts = response.data.found;
      } catch (error) {
        console.error("Error getting facts");
      }
    },
    async downloadOperationInfo($api, format, operationID, isAgentOutput) {
      switch (format) {
        case 0:
          format = "report";
          break;
        case 1:
          format = "event-logs";
          break;
        case 2:
          format = "csv";
          break;
        default:
          format = "report";
          break;
      }
      if (format !== "csv") {
        try {
          const response = await $api.post(
            `/api/v2/operations/${operationID}/${format}`,
            { enable_agent_output: isAgentOutput }
          );
          const data = JSON.stringify(response.data);
          const blob = new Blob([data], { type: "text/plain" });
          this.createDownloadReport(blob, "json", format);
        } catch (error) {
          console.error("Error downloading operation", error);
        }
      } else {
        const columns = ["Time Ran", "Ability Name", "Agent", "Host", "pid", "Link Command", "Plaintext Command"];
        const rows = this.operations[this.selectedOperationID].chain.map((link) => [
          link.decide, link.ability.name, link.paw, link.host, link.pid, link.command, link.plaintext_command,
        ]);
        const blob = new Blob([toCsv([columns, ...rows])], { type: "text/csv" });
        this.createDownloadReport(blob, "csv", format);
      }
    },
    createDownloadReport(blob, fileName, format) {
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.style.display = "none";
      a.href = url;
      a.download = `${
        this.operations[this.selectedOperationID].name
      }_${format}.${fileName}`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
    },
  },
});
