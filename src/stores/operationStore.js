import { describeError, showError } from "@/utils/errorUtil";
import { defineStore } from "pinia";
import { toRaw } from "vue";
import { toCsv } from "../utils/csv";
import { noteRequest, showNow, takeOver } from "../utils/liveUpdates";
import { serverList } from "../utils/serverList";
import { b64DecodeUnicode } from "../utils/utils";

const operations = serverList("operations", ({ id }) => id);

// The parts of an operation that an answer of /api/v2/changes has apart: [the list in the answer, the field that holds the id]
const PARTS = { adversary: ["adversaries", "adversary_id"], source: ["sources", "id"] };

export const useOperationStore = defineStore("operationStore", {
  state: () => {
    return {
      operations: {},
      selectedOperationID: "",
      selectedLink: {},
      facts: {},
      // The selected operation, after somebody else has deleted it
      deletedID: "",
    };
  },
  getters: {
    currentOperation(state) {
      return state.operations[state.selectedOperationID];
    },
  },
  actions: {
    // Whether the chosen operation stays on the page when somebody else has deleted it: a command can be half typed there
    staysDeleted(id) {
      if (id !== this.selectedOperationID) return false;
      this.deletedID = id;
      return true;
    },
    // It goes when the person leaves it
    dropDeleted() {
      if (!this.deletedID) return;
      if (this.selectedOperationID === this.deletedID) this.selectedOperationID = "";
      operations.drop(this, this.deletedID);
      this.deletedID = "";
    },
    // This one and loadOperation() throw the error of the request. `isArriving` when the page opens: then nobody has begun
    // anything, and a deleted operation goes.
    async loadOperations($api, options, isArriving = false) {
      const askAgain = noteRequest("operations");
      // TODO: Sort operations
      await operations.read(this, () => $api.get("/api/v2/operations", options), { stays: (id) => !isArriving && this.staysDeleted(id) });
      if (isArriving && !this.currentOperation) this.selectedOperationID = "";
      askAgain();
    },
    async loadOperation($api, operationID, options) {
      const askAgain = noteRequest("operations");
      await operations.readOne(this, operationID, () => $api.get(`/api/v2/operations/${operationID}`, options));
      askAgain();
    },
    async getOperations($api) {
      try {
        await this.loadOperations($api);
      } catch (error) {
        console.error("Error fetching operations", error);
        showError(`The list of operations could not be read. ${describeError(error)}`);
      }
    },
    async getOperation($api, operationID) {
        try {
          await this.loadOperation($api, operationID);
        } catch (error) {
          console.error("Error fetching operations", error);
        }
      },
    // Keeps only the operations with these ids. The others were deleted.
    dropOthers(ids) {
      const isThere = new Set(ids);
      if (isThere.has(this.deletedID)) this.deletedID = "";
      Object.keys(this.operations).filter((id) => !isThere.has(id) && !this.staysDeleted(id)).forEach((id) => operations.drop(this, id));
    },
    /*
     * Takes over an answer of /api/v2/changes. The steps, the agents, the profile, the fact source and the facts that meet a
     * goal are those of the selected operation. Of any other one the server tells only how many steps it has, and which
     * profile and fact source.
     * Returns the ids of the operations that are not here with all of that.
     */
    applyChanges({ operations: told, links, host_group, ids, ...lists }) {
      const missing = new Set();
      for (const { links_total, ...changed } of told) {
        const known = toRaw(this.operations[changed.id]) ?? { chain: [], host_group: [] };
        const isSelected = changed.id === this.selectedOperationID;
        let parts = { links_total };
        if (isSelected) {
          parts = { chain: takeOver(known.chain, links, "id"), host_group: takeOver(known.host_group, host_group, "paw", ids?.host_group) };
          if (parts.chain.length !== links_total || (ids && parts.host_group.length !== ids.host_group.length)) missing.add(changed.id);
        }
        for (const [name, [list, key]] of Object.entries(PARTS)) {
          const part = changed[name];
          if (!part) continue;
          const old = known[name]?.[key] === part[key] && known[name];
          const whole = isSelected && lists[list].find((item) => item[key] === part[key]);
          if (whole || old) changed[name] = whole || (old.name === part.name ? old : { ...old, ...part });
          else if (isSelected) missing.add(changed.id);
        }
        // With the goals, and all facts that meet them, only when they have changed
        changed.progress = { ...known.progress, ...changed.progress };
        // The selected operation is in each answer. The same one again is no change for the page.
        const isNew = parts.chain !== known.chain || parts.host_group !== known.host_group || Object.entries(changed).some(
          ([name, value]) => value !== known[name] && JSON.stringify(value) !== JSON.stringify(known[name]));
        if (isNew) operations.keep(this, { ...known, ...changed, ...parts });
      }
      if (ids) {
        ids.operations.filter((id) => !(id in this.operations)).forEach((id) => missing.add(id));
        this.dropOthers(ids.operations);
      }
      return [...missing];
    },
    // Throws the error of the request, the caller shows it
    async createOperation($api, operation) {
      const response = await $api.post("/api/v2/operations", operation);
      // The page can have heard of it already, and then of newer values
      if (!(response.data.id in this.operations)) operations.keep(this, response.data);
      this.selectedOperationID = response.data.id;
    },
    async deleteOperation($api, operationID) {
      try {
        await $api.delete(`/api/v2/operations/${operationID}`);
        // The page can have heard of it already, and somebody can have selected another one since
        if (this.selectedOperationID === operationID) this.selectedOperationID = "";
        operations.drop(this, operationID);
        showNow();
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
        const askAgain = noteRequest("operations");
        await operations.readOne(this, operationID, () => $api.patch(`/api/v2/operations/${operationID}`, { [field]: updateValue }));
        askAgain();
        showNow();
      } catch (error) {
        console.error("Error updating operation", error);
        throw error;
      }
    },
    // Throws the error of the request, the caller shows it
    async rerunOperation($api) {
      let { id, start, state, chain, host_group, links_total, changed_at, ...newOp } =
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
      await this.createOperation($api, newOp);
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
      const operationID = this.selectedOperationID;
      const askAgain = noteRequest("operations");
      try {
        const response = await $api.patch(
          `/api/v2/operations/${operationID}/links/${currentLink.id}`,
          updatedLink
        );
        const operation = this.operations[operationID];
        if (operation) operation.chain = takeOver(operation.chain, [response.data], "id");
        askAgain();
        showNow();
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
      showNow();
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
        showNow();
      }
    },
    async rerunLink($api, link) {
      await $api.post(
        `/api/v2/operations/${this.selectedOperationID}/potential-links`,
        link
      );
      showNow();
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
          showError(`The report could not be read. ${describeError(error)}`);
          return false;
        }
      } else {
        const columns = ["Time Ran", "Ability Name", "Agent", "Host", "pid", "Link Command", "Plaintext Command"];
        const rows = this.operations[this.selectedOperationID].chain.map((link) => [
          link.decide, link.ability.name, link.paw, link.host, link.pid, link.command, link.plaintext_command,
        ]);
        const blob = new Blob([toCsv([columns, ...rows])], { type: "text/csv" });
        this.createDownloadReport(blob, "csv", format);
      }
      return true;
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
