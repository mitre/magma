import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { vi } from "vitest";

import objects from "./fixtures/serverObjects.json";
import AgentsView from "../views/AgentsView.vue";

// The server gives a user only the agents that this user may see. The page cannot know whether there are others, so it says
// so in one sentence when it has none to show. It neither counts nor names what it does not get.

const SENTENCE = /\bagents?\b.*\b(other|another)\b.*\bgroups?\b.*\bnot\b.*\b(shown|listed|visible)\b/i;
let page;
let $api;
async function open(agents) {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const pinia = createPinia();
  setActivePinia(pinia);
  $api = { get: vi.fn(async (url) => ({ data: url === "/api/v2/agents" ? structuredClone(agents) : {} })) };
  page = mount(AgentsView, { global: { plugins: [pinia], provide: { $api }, stubs: { DeployModal: true, ConfigModal: true, DetailsModal: true } } });
  await flushPromises();
}
afterEach(() => {
  page.unmount();
  vi.useRealTimers();
});

test("without an agent the page says that agents of another group are not shown", async () => {
  await open([]);
  expect(page.text()).toContain("No deployed agents");
  const sentences = page.findAll("p").map((part) => part.text()).filter((text) => SENTENCE.test(text));
  expect(sentences).toHaveLength(1);
  expect(sentences[0]).not.toMatch(/\d|\bred\b|\bblue\b/i);
});

test("the page does not ask the server about other agents", async () => {
  await open([]);
  expect($api.get.mock.calls.map(([url]) => url).sort()).toEqual(["/api/v2/agents"]);
});

test("with an agent the page shows it instead", async () => {
  await open([objects.agent]);
  expect(page.text()).toContain(objects.agent.paw);
  expect(page.text()).not.toContain("No deployed agents");
});
