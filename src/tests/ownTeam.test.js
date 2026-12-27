import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

import objects from "./fixtures/serverObjects.json";
import DeployModal from "../components/agents/DeployModal.vue";
import { useAuthStore } from "../stores/authStore";
import { useCoreDisplayStore } from "../stores/coreDisplayStore";
import AgentsView from "../views/AgentsView.vue";

// The blue team sees only agents that were started for it, and the first deploy command is one for the red team. So the page and
// the window with the commands say how an agent gets into the team, also when there are some already. The red team needs no such words.
const HOW = '-group blue';
const parts = { "the page with agents": [AgentsView, [objects.agent]], "the page without agents": [AgentsView, []], "the window with the commands": [DeployModal, []] };

let wrapper;
async function open(part, agents, group) {
  const pinia = createPinia();
  setActivePinia(pinia);
  useAuthStore().group = group;
  const $api = { get: async (url) => ({ data: url === "/api/v2/agents" ? structuredClone(agents) : {} }) };
  const stubs = { ConfigModal: true, DetailsModal: true, ...(part === AgentsView ? { DeployModal: true } : {}) };
  wrapper = mount(part, { global: { plugins: [pinia], provide: { $api }, directives: { tooltip: {}, pressable: {} }, stubs } });
  useCoreDisplayStore().modals.agents.showDeploy = true;
  await flushPromises();
}
afterEach(() => wrapper.unmount());

test.each(Object.keys(parts))("%s tells the blue team how an agent gets into it", async (name) => {
  await open(...parts[name], "BLUE");
  const sentences = wrapper.findAll("p").map((part) => part.text()).filter((text) => text.includes(HOW));
  expect(sentences).toHaveLength(1);
  expect(sentences[0]).toMatch(/started with the group "blue"/);
});

test.each(Object.keys(parts))("%s has no such words for the red team", async (name) => {
  await open(...parts[name], "RED");
  expect(wrapper.text()).not.toContain(HOW);
});
