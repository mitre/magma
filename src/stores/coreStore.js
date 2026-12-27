import { defineStore } from "pinia";
import { describeError, showError } from "@/utils/errorUtil";
import { makeTurns, serverList } from "@/utils/serverList";

const planners = serverList("planners", ({ id }) => id, "planners");
const obfuscators = serverList("obfuscators", ({ name }) => name, "obfuscators");
const contacts = serverList("contacts", ({ name }) => name, "contacts");
const availableContacts = serverList("availableContacts", (name) => name, "contacts with a report");
const availablePlugins = serverList("availablePlugins", ({ name }) => name, "plugins");
const takeConfigTurn = makeTurns();

const DEFAULT_USER_SETTINGS = {
  collapseNavigation: false,
};

// Caldera gives each step of a change up to 65 seconds. A change that takes several long steps, such as
// one that fails and is undone, can take longer than this. The page then says that it may still finish.
const PLUGIN_CHANGE_TIMEOUT = 90000;

export const useCoreStore = defineStore("coreStore", {
  state: () => {
    return {
      mainConfig: {},
      availablePlugins: [],
      planners: [],
      obfuscators: [],
      userSettings: {},
      contacts: [],
      availableContacts: [],
      hideDisabledPlugins: false,
    };
  },
  getters: {
    // The plugins that run now. The settings only say what the next start will do.
    enabledPlugins: (state) =>
      state.availablePlugins.filter(({ enabled }) => enabled).map(({ name }) => name),
  },
  actions: {
    async getMainConfig($api) {
      const isLast = takeConfigTurn();
      try {
        const response = await $api.get("/api/v2/config/main");
        if (isLast()) this.mainConfig = response.data;
      } catch (error) {
        console.error("Error fetching main config", error);
        showError(`The settings could not be read. ${describeError(error)}`);
      }
    },
    // As getAgents() of the agentStore
    async getAvailablePlugins($api, options, reading) {
      await availablePlugins.read(this, () => $api.get("/api/v2/plugins", options), reading);
    },
    // Caldera answers when the change is done. The browser stops waiting before that if a plugin hangs.
    async switchPlugin($api, name, enabled) {
      const response = await $api.patch(`/api/v2/plugins/${encodeURIComponent(name)}`, { enabled }, { timeout: PLUGIN_CHANGE_TIMEOUT });
      return response.data;
    },
    async reloadPlugin($api, name) {
      const response = await $api.post(`/api/v2/plugins/${encodeURIComponent(name)}/reload`, {}, { timeout: PLUGIN_CHANGE_TIMEOUT });
      return response.data;
    },
    async updateMainConfigSetting($api, key, value) {
      try {
        await $api.patch("/api/v2/config/main", {
          prop: key,
          value: value,
        });
        takeConfigTurn();
        this.mainConfig[key] = value;
      } catch (error) {
        throw error;
      }
    },
    async getPlanners($api) {
      try {
        await planners.read(this, () => $api.get("/api/v2/planners"));
      } catch (error) {
        console.error("Error getting planners", error);
      }
    },
    async getObfuscators($api) {
      try {
        await obfuscators.read(this, () => $api.get("/api/v2/obfuscators"));
      } catch (error) {
        console.error("Error getting obfuscators", error);
      }
    },
    async getContacts($api) {
      try {
        await contacts.read(this, () => $api.get("/api/v2/contactlist"));
      } catch (error) {
        console.error("Error getting list of contacts", error);
      }
    },
    async getAvailableContacts($api, contact) {
      try {
        await availableContacts.read(this, () => $api.get("/api/v2/contacts"));
      } catch (error) {
        console.error("Error getting contacts", error);
      }
    },
    async downloadContactReport($api, contact) {
      try {
        const response = await $api.get(`/api/v2/contacts/${contact}`);
        this.downloadJson(`${contact}_contact_report`, response.data);
      } catch (error) {
        console.error("Error downloading contact report", error);
        showError(`The report could not be read. ${describeError(error)}`);
      }
    },
    getUserSettings() {
      const settings = localStorage.getItem("calderaUserSettings");
      this.userSettings = JSON.parse(settings) || DEFAULT_USER_SETTINGS;
    },
    modifyUserSettings(setting, value) {
      if (!Object.keys(DEFAULT_USER_SETTINGS).includes(setting)) return;
      this.userSettings[setting] = value;
      localStorage.setItem(
        "calderaUserSettings",
        JSON.stringify(this.userSettings)
      );
    },
    downloadJson(filename, data) {
      let dataStr =
        "data:text/json;charset=utf-8," +
        encodeURIComponent(JSON.stringify(data, null, 2));
      let downloadAnchorNode = document.createElement("a");
      downloadAnchorNode.setAttribute("href", dataStr);
      downloadAnchorNode.setAttribute("download", filename + ".json");
      document.body.appendChild(downloadAnchorNode);
      downloadAnchorNode.click();
      downloadAnchorNode.remove();
    },
  },
});
