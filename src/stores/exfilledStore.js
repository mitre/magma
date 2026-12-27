import { describeError, showError } from "@/utils/errorUtil";
import { defineStore } from "pinia";
import { makeTurns } from "@/utils/serverList";

const takeTurn = makeTurns();

// The server lists { agent: { operation: { name of a file: its path } } }. A file for which the agent has no folder of an
// operation stands beside these folders. Here it gets one without a name, so that every file lies equally deep.
function sortIntoFolders(entries) {
  const isFile = ([, entry]) => typeof entry === "string";
  const files = Object.entries(entries).filter(isFile);
  const folders = Object.entries(entries).filter((entry) => !isFile(entry));
  return Object.fromEntries([...(files.length ? [["", Object.fromEntries(files)]] : []), ...folders]);
}

export const useExfilledStore = defineStore("exfilledStore", {
  state: () => ({
    exfilDir: "",
    files: {},
  }),
  getters: {
    // Every file with its path on the server and with the names on the way to it, which are its address in the API
    allFiles: ({ files }) => Object.entries(files).flatMap(([agent, operations]) => Object.entries(operations).flatMap(([operation, names]) => (
      Object.entries(names).map(([name, path]) => ({ name, path, address: [agent, operation, name].filter(Boolean).join("/") }))
    ))),
  },
  actions: {
    setExfilDir(dir) {
      this.exfilDir = dir;
    },
    // Returns true if these are the files that the server has said now
    async loadFiles($api, operationID) {
      const isLast = takeTurn();
      try {
        const response = await $api.get("/api/v2/exfil_files", { params: { operation_id: operationID } });
        if (!isLast()) return false;
        this.files = Object.fromEntries(Object.entries(sortIntoFolders(response.data)).map(([agent, entries]) => [agent, sortIntoFolders(entries)]));
        return true;
      } catch (error) {
        console.error("Error fetching exfilled files", error);
        showError(`The list of files could not be read. ${describeError(error)}`);
        return false;
      }
    },
  },
});
