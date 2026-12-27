import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { toast } from "bulma-toast";
import { h } from "vue";
import { vi } from "vitest";

import DeployModal from "../components/agents/DeployModal.vue";
import { useCoreDisplayStore } from "../stores/coreDisplayStore";

// The window that shows how to start an agent loads the start command of the chosen agent from the server. A person can
// choose another agent before the answer comes, and an earlier answer can arrive after a later one. The command that is
// shown must be the one of the agent that is chosen right now, never the one of the agent that was chosen before.
vi.mock("bulma-toast", () => ({ toast: vi.fn() }));

// Each agent type has its own start command, so one can be told from another on the page.
const ability = (id, name) => ({ ability_id: id, name, description: name, executors: [{ platform: "linux", name: "sh", command: `#{server}/${id}` }] });
const agents = { "a-1": ability("a-1", "Sandcat"), "a-2": ability("a-2", "Manx") };
const commandFor = (id) => `start-${id}-on-the-host`;
const deployAnswer = (id) => ({ abilities: [{ command: commandFor(id), platform: "linux", executor: "sh", description: `${id} runs`, variations: [] }], app_config: {} });

// The deploy_commands answers wait here until the test lets each one through, so it can let a later one through first.
let pending;
function server() {
  pending = [];
  return {
    get: (url) => {
      if (url === "/api/v2/abilities") return Promise.resolve({ data: Object.values(agents) });
      if (url === "/api/v2/config/agents") return Promise.resolve({ data: { deployments: Object.keys(agents), bootstrap_abilities: [], deadman_abilities: [] } });
      const match = url.match(/\/deploy_commands\/(.+)$/);
      if (match) return new Promise((resolve, reject) => pending.push({ id: match[1], resolve, reject }));
      return Promise.resolve({ data: [] });
    },
  };
}
async function answer(id, ok = true) {
  const index = pending.findIndex((request) => request.id === id);
  if (index < 0) throw new Error(`no request waiting for ${id}`);
  const [request] = pending.splice(index, 1);
  if (ok) request.resolve({ data: deployAnswer(id) });
  else request.reject(Object.assign(new Error("refused"), { response: { status: 500 } }));
  await flushPromises();
}

let wrapper;
async function open() {
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false });
  useCoreDisplayStore().modals.agents.showDeploy = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
  wrapper = mount({ render: () => h("div", h(DeployModal)) }, {
    attachTo: document.body,
    global: { plugins: [pinia], provide: { $api: server() }, stubs: { "font-awesome-icon": true }, directives: { tooltip: {} } },
  });
  await flushPromises();
}
afterEach(() => {
  wrapper?.unmount();
  document.body.innerHTML = "";
});

async function choose(id) {
  const select = document.body.querySelector("select");
  select.value = id;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await flushPromises();
}
// The commands only show once a platform is chosen. Both agents run on Linux, so the choice stays.
async function chooseLinux() {
  const linux = [...document.body.querySelectorAll(".platform")].find((platform) => platform.textContent.includes("Linux"));
  linux.click();
  await flushPromises();
}
const shows = (id) => document.body.textContent.includes(commandFor(id));

test("a late answer for the agent chosen before is not shown for the agent chosen now", async () => {
  await open();
  await choose("a-1");
  await chooseLinux();
  await choose("a-2");
  // The later choice is answered first, then the earlier one arrives late.
  await answer("a-2");
  await answer("a-1");
  expect(shows("a-2")).toBe(true);
  expect(shows("a-1")).toBe(false);
});

test("while the new agent loads, the command of the agent chosen before is gone", async () => {
  await open();
  await choose("a-1");
  await chooseLinux();
  await answer("a-1");
  expect(shows("a-1")).toBe(true);
  // Choose another agent; its answer has not come yet.
  await choose("a-2");
  expect(shows("a-1")).toBe(false);
  expect(shows("a-2")).toBe(false);
  await answer("a-2");
  expect(shows("a-2")).toBe(true);
});

test("after the new agent fails to load, the command of the agent chosen before is not shown", async () => {
  await open();
  await choose("a-1");
  await chooseLinux();
  await choose("a-2");
  await answer("a-2", false);
  expect(toast.mock.calls.map(([{ message }]) => message.textContent ?? message)).toEqual([expect.stringContaining("The commands of this agent could not be read")]);
  await answer("a-1");
  expect(shows("a-1")).toBe(false);
  expect(shows("a-2")).toBe(false);
});
