import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { vi } from "vitest";

import App from "../App.vue";
import router from "../router.js";
import { CHANGES, WAIT, tellEverything } from "./changesServer";
import objects from "./fixtures/serverObjects.json";

// For tests about going from page to page, and about what somebody else changes in the meantime. Opens the whole web interface
// with its own router and stores, and a server that has several of everything.
// A test that uses this has to mock axios, because router.js makes its own connection to the server.

const { ability, adversary, agent, contact, link, objective, obfuscator, operation, planner, plugin, source } = objects;
const fullOperation = { ...operation, state: "running", adversary, planner, source, objective, host_group: [agent], chain: [{ ...link, ability, executor: ability.executors[0] }] };

// Two, so that a test can see when the chosen one is lost: a page begins with the first
const EXECUTORS = ["proc", "sh"];

// The texts by which a person tells two objects of a list apart. `word` is in all of them.
const makers = {
  abilities: (word, system) => ({
    ...ability, ability_id: `${word}-id`, name: `${word}-ability`, tactic: `${word}-tactic`, technique_id: `${word}-T1`, technique_name: `${word}-technique`,
    plugin: `${word}-plugin`, executors: EXECUTORS.map((name) => ({ ...ability.executors[0], name, platform: system })),
  }),
  adversaries: (word) => ({ ...adversary, adversary_id: `${word}-id`, name: `${word}-profile` }),
  agents: (word, system) => ({ ...agent, paw: `${word}-paw`, display_name: `${word}-agent`, host: `${word}-host`, group: `${word}-group`, platform: system, executors: EXECUTORS }),
  objectives: (word) => ({ ...objective, id: `${word}-id`, name: `${word}-objective` }),
  obfuscators: (word) => ({ ...obfuscator, name: `${word}-obfuscator` }),
  operations: (word) => ({ ...fullOperation, id: `${word}-id`, name: `${word}-operation` }),
  planners: (word) => ({ ...planner, id: `${word}-id`, name: `${word}-planner` }),
  schedules: (word) => ({ id: `${word}-id`, schedule: "0 0 1 1 *", task: { ...fullOperation, name: `${word}-schedule` } }),
  sources: (word) => ({ ...source, id: `${word}-id`, name: `${word}-source` }),
};
export const OLD = ["first", "second"];
export const NEW = "third";
const copy = (value) => structuredClone(value);
// How often the server looks if there is something new, in ms
const LOOK = 500;

export function makeServer() {
  const lists = Object.fromEntries(Object.entries(makers).map(([name, make]) => [name, OLD.map((word, index) => make(word, ["linux", "windows"][index]))]));
  const others = {
    "config/agents": { ...objects.agentConfig, deployments: [...OLD, NEW].map((word) => `${word}-id`) },
    "config/main": objects.mainConfig,
    contactlist: [contact],
    contacts: [contact.name],
    exfil_files: {},
    health: objects.health,
    "operations/summary": [],
    payloads: ["/payloads/first.sh", "/payloads/second.sh"],
    plugins: [plugin],
  };
  const server = {
    lists,
    // "GET agents", one for each request. A question for changes is "ASK changes", because it changes nothing.
    requests: [],
    // A request waits for this
    gate: null,
    // The next request of this kind waits for this
    held: null,
    // Somebody else adds one of everything
    addNew: () => Object.entries(makers).forEach(([name, make]) => lists[name].push(make(NEW, "linux"))),
    // The server is slow until the function that this returns is called
    hold() {
      let release;
      server.gate = new Promise((resolve) => { release = resolve; });
      return async () => { server.gate = null; release(); await flushPromises(); };
    },
    // Only the next answer to this request, for example "GET agents", is late. It has what was there when it was asked for.
    // The function that this returns lets it go, and tells whether there was one.
    holdNext(request) {
      const held = { request };
      held.gate = new Promise((resolve) => { held.release = resolve; });
      server.held = held;
      return async () => { const isAsked = server.held !== held; server.held = null; held.release(); await flushPromises(); return isAsked; };
    },
  };
  const answer = (method, path) => {
    const [name, id] = path.split("/");
    if (path in others) return { status: 200, data: copy(others[path]) };
    if (name === "deploy_commands") return { status: 200, data: { abilities: [objects.deployCommand], app_config: {} } };
    if (name === "facts") return { status: 200, data: { found: [] } };
    if (!lists[name]) return { status: 200, data: [] };
    return { status: 200, data: copy(id ? lists[name].find((item) => Object.values(item).includes(id)) ?? {} : method === "GET" ? lists[name] : lists[name][0]) };
  };
  // Without a marker the page loads everything. With one it gets its answer when something is new, or after a while: what is
  // new, and the open operation. The marker is what the page knows.
  async function answerChanges({ since, operation }, signal) {
    const look = () => JSON.stringify([...lists.operations, ...lists.agents].map((item) => JSON.stringify(item)));
    for (let time = 0; since === look() && time < WAIT && !signal.aborted; time += LOOK) await new Promise((resolve) => { setTimeout(resolve, LOOK); });
    const known = new Set(JSON.parse(since ?? "[]"));
    const { operations, agents, ...all } = tellEverything(lists, operation);
    const isNew = (kind, index) => !known.has(JSON.stringify(lists[kind][index]));
    return { status: 200, data: copy({
      ...all, access: ["RED", "APP"], cursor: look(), reset: !since,
      operations: operations.filter(({ id }, index) => id === operation || isNew("operations", index)),
      agents: agents.filter((_, index) => isNew("agents", index)),
    }) };
  }
  const askChanges = (question, { signal }) => {
    server.requests.push("ASK changes");
    const canceled = new Promise((_, reject) => { signal.addEventListener("abort", () => reject(new Error("canceled"))); });
    return Promise.race([canceled, Promise.resolve(server.gate).then(() => answerChanges(question, signal))]);
  };
  const ask = (method) => async (url, ...given) => {
    if (url === CHANGES) return askChanges(...given);
    const path = url.replace(/^\/api\/v2\/|^\//, "");
    const request = `${method} ${path}`;
    server.requests.push(request);
    if (server.held?.request === request) {
      const { gate } = server.held;
      const early = answer(method, path);
      server.held = null;
      await gate;
      return early;
    }
    await server.gate;
    return answer(method, path);
  };
  server.$api = { head: async () => {}, get: ask("GET"), post: ask("POST"), put: ask("PUT"), patch: ask("PATCH"), delete: ask("DELETE") };
  return server;
}

// The pages of the router, without those that need the page of a plugin
export const pages = router.getRoutes().filter(({ name, components, path }) => components && name !== "login" && !path.includes(":")).map(({ path }) => path);

// Draws the whole web interface as main.js does. `server` answers its requests, and `pinia` holds its stores. Returns the
// wrapper at once, before anything has been answered.
export const mountApp = (server, pinia) => mount(App, {
  attachTo: document.body,
  global: {
    plugins: [pinia, router],
    provide: { $api: server.$api },
    stubs: { "font-awesome-icon": true, "router-link": true, "v-network-graph": { render: () => null, methods: { exportAsSvgText: async () => "<svg></svg>" } } },
    directives: { tooltip: {}, focus: {} },
    config: { warnHandler() {} },
  },
});

export async function openApp(server, path) {
  // The router asks its store who is signed in, before the page is there
  const pinia = createPinia();
  setActivePinia(pinia);
  await router.push(path);
  const wrapper = mountApp(server, pinia);
  await flushPromises();
  return {
    wrapper,
    // Without waiting for what the new page asks for
    async go(to) { await router.push(to); await flushPromises(); },
    close() { wrapper.unmount(); document.body.innerHTML = ""; },
  };
}

export const all = (selector, area = document) => [...area.querySelectorAll(selector)];
export const findButton = (text, area) => all("button", area).find((button) => button.textContent.trim() === text);
export async function press(button) {
  // Vue ignores an event on its way up that is not newer than the part
  vi.setSystemTime(Date.now() + 1);
  button.click();
  await flushPromises();
}
export async function write(field, value) {
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  await flushPromises();
}
export async function choose(list, text) {
  list.selectedIndex = [...list.options].findIndex((option) => option.text.includes(text));
  list.dispatchEvent(new Event("change", { bubbles: true }));
  await flushPromises();
}
export const chosen = (list) => list.selectedOptions[0]?.text.trim();

export function prepareApp() {
  ["log", "warn", "error"].forEach((name) => vi.spyOn(console, name).mockImplementation(() => {}));
  // Everything a page repeats by itself. The rest of the test goes on by the real time.
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  Object.assign(window, { scrollTo() {}, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } });
  Element.prototype.scrollIntoView = () => {};
  // For the buttons that copy or save something
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } });
  Object.assign(URL, { createObjectURL: () => "#", revokeObjectURL() {} });
}
export async function pass(seconds) {
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  await flushPromises();
}
