import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import * as messages from "bulma-toast";
import { h } from "vue";
import { vi } from "vitest";

import App from "../App.vue";
import operationAnswer from "./fixtures/operationAnswer.json";
import stepsAnswer from "./fixtures/stepsAnswer.json";
import { CHANGES, tellEverything } from "./changesServer";

// For tests about everything that a person can see. Opens a view with a server that has some of everything, clicks on
// everything and chooses every option of every list. It finds the views, the buttons and the lists itself.

export const views = { ...import.meta.glob("../views/*.vue", { eager: true, import: "default" }), "../App.vue": App };

export const SYSTEMS = ["linux", "darwin", "windows"];
// The sentences of the server that name a system: base_planning_svc.py, planning_svc.py and c_operation.py
const REASONS = SYSTEMS.flatMap((system) => [
  `The step has no value for demo.zone on ${system}`,
  `The ability has no command for ${system}`,
  `Needs ${system}`,
]).concat("Needs linux or windows");
export const STEP_VALUE = "Europe/";

// The answers of the server. `order` is the order in which it stores the systems of a step.
function makeAnswers(order) {
  const command = "date #{demo.zone}";
  const ability = {
    ability_id: "ab-zone", name: "Time in a zone", description: "Prints the time", plugin: "demo", privilege: "", singleton: false,
    tactic: "discovery", technique_id: "T1124", technique_name: "System Time Discovery", requirements: [],
    executors: SYSTEMS.map((platform) => ({
      platform, name: "sh", command, timeout: 60, cleanup: ["true"], parsers: [], payloads: [], variations: [],
    })),
  };
  // The first use has no value for one system, the second one has a value for each
  const use = (step_id, systems) => ({
    ability_id: ability.ability_id,
    metadata: {
      step_id,
      group: "g",
      executor_facts: Object.fromEntries(systems.map((system) => [system, [{ trait: "demo.zone", value: `${STEP_VALUE}${step_id}${SYSTEMS.indexOf(system)}` }]])),
    },
  });
  const steps = [use("a", order.filter((system) => system !== "darwin")), use("b", order)];
  const objective = { ...operationAnswer.objective, id: "o-1", name: "Goal" };
  const adversary = { ...operationAnswer.adversary, adversary_id: "p-1", name: "Zones", objective: objective.id, atomic_ordering: steps };
  const agents = SYSTEMS.map((platform, index) => ({ ...operationAnswer.host_group[0], platform, paw: `paw${index}`, host: `host${index}` }));
  const chain = operationAnswer.chain.map((link, index) => ({ ...link, output: "True", ...(index === 1 && { status: -1, finish: null, collect: "", output: "False" }) }));
  const operation = { ...operationAnswer, state: "running", adversary, host_group: agents, chain };
  const notRun = REASONS.map((text, index) => ({ paw: `paw${index}`, host: `host${index}`, code: "value_missing", text }));
  const hosts = Object.fromEntries(agents.map(({ host, platform }) => [host, { host, platform, reachable_hosts: [], host_ip_addrs: [] }]));
  const deployed = { name: "sh", executor: "sh", command, description: "In the background", variations: [{ command, description: "Another way" }] };
  const source = { id: "s-1", name: "Facts", facts: [{ trait: "demo.zone", value: "UTC", name: "demo.zone" }], rules: [], relationships: [] };
  return [
    // Whole paths, because the first that fits is the answer
    [/\/v2\/agents$/, agents],
    [/\/v2\/agents\/[^/]+$/, agents[0]],
    [/\/config\/agents$/, { deployments: [ability.ability_id], bootstrap_abilities: [] }],
    [/\/config\/main$/, { plugins: ["demo"], reports_dir: "/tmp" }],
    [/\/deploy_commands\//, { abilities: SYSTEMS.map((platform) => ({ ...deployed, platform })), app_config: {} }],
    [/\/abilities$/, [ability]],
    [/\/adversaries$/, [adversary]],
    [/\/operations\/[^/]+\/hosts$/, { hosts, agents: Object.fromEntries(agents.map((agent) => [agent.paw, agent])) }],
    [/\/operations\/[^/]+\/steps$/, { ...stepsAnswer, steps: [{ ...stepsAnswer.steps[0], not_run: notRun }] }],
    [/\/operations\/[^/]+$/, operation],
    [/\/operations$/, [operation]],
    [/\/result$/, { result: btoa(JSON.stringify({ stdout: "UTC", stderr: "" })) }],
    [/\/facts\//, { found: ["UTC", "CET"].map((value) => ({ name: "demo.zone", trait: "demo.zone", value, origin_type: "LEARNED" })) }],
    [/\/objectives$/, [objective]],
    [/\/planners$/, [{ id: "atomic", name: "atomic", description: "One by one" }]],
    [/\/obfuscators$/, [{ name: "plain-text", description: "None" }]],
    [/\/contactlist$/, [{ name: "http", description: "Agents ask over HTTP" }]],
    [/\/contacts$/, ["HTTP"]],
    [/\/sources$/, [source]],
    [/\/sources\//, source],
    [/\/schedules$/, [{ id: "c-1", schedule: "0 1 * * *", task: { ...operation, source: { id: source.id }, planner: { id: "atomic" } } }]],
    [/\/payloads$/, ["tool.sh", "data/payloads/tool.sh", "data/payloads/other.sh"]],
    [/\/health$/, { access: "RED", version: "1", plugins: [{ name: "demo", enabled: true }] }],
    [/\/plugins$/, [
      { name: "demo", enabled: true, state: "on", live: ["on", "off", "reload"] },
      { name: "other", enabled: false, state: "off", live: ["on", "off", "reload"] },
    ]],
  ];
}

// The parts of the graph that a mouse can reach. The real one needs a browser that can draw.
const graph = {
  props: ["nodes", "eventHandlers"],
  setup: ({ nodes, eventHandlers }) => () => Object.keys(nodes).map((node) => h("i", {
    onClick: () => ["node:pointerover", "node:click"].forEach((name) => eventHandlers[name]({ node })),
  })),
};
const showTooltip = (element, { value }) => element.setAttribute("data-tooltip", value?.content ?? value);

// Vue keeps its handlers under this name
const getHandlers = (element) => element[Object.getOwnPropertySymbols(element).find(({ description }) => description === "_vei")];

// What a person can do with an element
function getAction(element) {
  if (element.matches(":disabled")) return undefined;
  if (element.matches("option")) return "change";
  if (element.type === "submit" && element.form && getHandlers(element.form)?.onSubmit) return "click";
  const handlers = getHandlers(element);
  // A box that does something at once is a button. The boxes of a form wait for its button.
  if (element.type === "checkbox" && handlers?.onChange) return "click";
  // A part that opens a menu beside it for the mouse and for the keyboard
  if (handlers?.onFocusin && handlers.onMouseenter && !handlers.onClick) return "mouseenter";
  return handlers?.onFocus ? "focus" : handlers?.onClick && "click";
}

// What a person can write into a field, so that it differs from what the server has sent. A field with a number gets one
// that fits a time and a count. A search stays empty, because it hides the rest of its list.
const FIELDS = "input:not([type=radio], [type=checkbox], [type=file], :disabled), textarea:not(:disabled)";
function fillIn(field) {
  if (/search/i.test(field.placeholder)) return;
  const isDone = field.value.endsWith("text");
  if (field.placeholder.startsWith("* * * * *")) field.value = "0 0 1 1 *";
  else if (field.type === "number") field.value = "60";
  else if (!isDone) field.value += "text";
  field.dispatchEvent(new Event("input", { bubbles: true }));
}
// A profile, because a page reads this file. The other files can be anything.
const FILE = "adversary_id: p-2\nname: From a file\ndescription: Two uses\natomic_ordering:\n- ab-zone\n";
async function chooseFile(field) {
  Object.defineProperty(field, "files", { configurable: true, value: [new File([FILE], "text.yml")] });
  // A page empties the field, so that the same file can be chosen again
  Object.defineProperty(field, "value", { configurable: true, value: "", writable: true });
  field.dispatchEvent(new Event("change", { bubbles: true }));
  // The page reads it later
  await new Promise((resolve) => { setTimeout(resolve, 20); });
}

export const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
// For `answer` below: two of each object and of each setting, so that there is something else to choose
export function addSecond(path, data) {
  if (path.includes("config")) return { ...data, ...Object.fromEntries(Object.entries(data).map(([name, value]) => [`${name}_2`, value])) };
  if (!Array.isArray(data) || data.length !== 1 || !isObject(data[0])) return data;
  const rename = (item) => Object.fromEntries(Object.entries(item).map(([name, value]) => [name, /^(id|name|\w+_id)$/.test(name) ? `${value}-2` : value]));
  const second = rename(data[0]);
  // The commands of an operation are its own
  return [data[0], { ...second, ...(second.chain && { chain: second.chain.map(rename) }) }];
}

// The file of the part that an element belongs to
export function fileOf(element) {
  let part = element.__vueParentComponent;
  while (part && !part.type.__file) part = part.parent;
  return part?.type.__file;
}

// The rows of a list are alike, and some buttons add a row with more buttons. One of a kind for each system is enough.
const kindOf = (element) =>
  `${element.tagName} ${element.className} ${element.getAttribute("aria-label") ?? element.textContent}`.replace(/\d+/g, "#");

// Opens a view and does everything a person can do in it. Calls look() after each action, with its element, and waits for it.
// Returns the files of the parts that were on the screen.
// `answer` can change what the server sends for a path, and gets the address too. Each error of a page goes to `onError`.
// `later` does the same, but only after a click has shown new parts and their fields are filled: the page reads everything
// again, and each button of these parts is pressed. Then the server sends the first data again. In the end this happens
// once more with all buttons of the page. `onReadAgain` counts how often, and `beforeReadAgain` can note what is there before.
// `refuse` gets each request, for example "POST" and "/api/v2/agents", and returns the error that the page gets, if any. It can
// also return an answer of its own, such as { data: ... }. isChange() tells whether the request changes something.
// `isFilledIn` writes something into every field, ticks every box, chooses something in every list and every file before each
// action, and presses the buttons beside a new field at once. A page then sends what it does not send without a name, for example.
// `leavesBoxes` leaves the boxes with a tick as they are, also with `isFilledIn`.
// `onAction` runs after each click, before the page can show the answer to a request that `refuse` holds back. It gets a
// function that clicks once more, if a person could, and the element.
// `isFocused` gives each element the focus before it is pressed, as the keyboard does.
// `state` is what the stores hold already, for example from the last visit.
// `isOnlyOpened` stops before the first click. `isFromTheEnd` begins with the last button, so that "Add" comes before "Back".
export const isChange = (method, url) => method !== "GET" && url !== CHANGES;
// The server tells the open page what is new, as it does at once. A page that does not ask for changes hears nothing.
let tellPage = () => {};
export async function tellNews(isReset = false) {
  tellPage(isReset);
  await flushPromises();
}
const refuseChanges = (method, url) => (isChange(method, url) ? new Error("refused") : undefined);
export async function explore(view, look, order = SYSTEMS, options = {}) {
  const { answer = (path, data) => data, onError = () => {}, later, beforeReadAgain = () => {}, onReadAgain = () => {}, refuse = refuseChanges, isOnlyOpened = false, isFromTheEnd = false, isFilledIn = false, leavesBoxes = false, isFocused = false, onAction, state } = options;
  let isLater = false;
  // What the page does every few seconds, or after a few seconds, without waiting for it
  const repeated = new Map();
  if (later) {
    const { setTimeout: start, clearTimeout: end } = globalThis;
    let last = 0;
    const repeat = (action) => { repeated.set(last += 1, action); return last; };
    vi.stubGlobal("setInterval", repeat);
    vi.stubGlobal("clearInterval", (id) => repeated.delete(id));
    vi.stubGlobal("setTimeout", (action, time, ...given) => {
      if (!(time > 2000)) return start(action, time, ...given);
      const id = repeat(() => { repeated.delete(id); return action(); });
      return id;
    });
    vi.stubGlobal("clearTimeout", (id) => (repeated.delete(id) ? undefined : end(id)));
  }
  // The questions for changes that wait for an answer
  const waiting = new Set();
  tellPage = (isReset) => [...waiting].forEach((tell) => tell(isReset));
  // What the page can hear of is in the lists of the server
  function tellChanges({ operation: opened }) {
    const [operations, agents] = ["/api/v2/operations", "/api/v2/agents"].map((url) => {
      const [path, data] = answers.find(([path]) => path.test(url));
      return [(isLater ? later : answer)(path.source, structuredClone(data), url)].flat().filter(Boolean);
    });
    return tellEverything({ operations, agents }, opened);
  }
  let isDeleted = false;
  const answerChanges = (question, signal) => new Promise((resolve, reject) => {
    if (!question.since || isDeleted) {
      isDeleted = false;
      return resolve({ data: { cursor: "first", reset: true } });
    }
    // As if the server had started again: then the page loads everything
    const tell = (isReset) => { waiting.delete(tell); resolve({ data: isReset ? { cursor: "first", reset: true } : tellChanges(question) }); };
    waiting.add(tell);
    return signal.addEventListener("abort", () => { waiting.delete(tell); reject(new Error("canceled")); });
  });
  const answers = makeAnswers(order);
  const ask = async (method, url, body, options) => {
    const error = await refuse(method, url, body);
    if (error?.data) return error;
    if (error) throw error;
    if (options?.signal?.aborted) throw new Error("canceled");
    if (url === CHANGES) return answerChanges(body, options.signal);
    const [path, data] = answers.find(([path]) => path.test(url)) ?? [/./, []];
    if (method !== "GET") {
      // The server answers a change with the whole object
      const changed = { ...body, ...structuredClone(Array.isArray(data) ? data[0] : data), id: "new" };
      // It keeps a new operation, because the page asks what there is. A deleted one comes back with the next question for changes,
      // so that the rest of the page can be tried.
      const operations = answers.find(([path]) => path.test("/api/v2/operations"))[1];
      if (data === operations && !data.some(({ id }) => id === "new")) data.push(structuredClone(changed));
      isDeleted ||= method === "DELETE" && data === answers.find(([path]) => path.test("/operations/deleted"))[1];
      return { status: 200, data: changed };
    }
    return { data: (isLater ? later : answer)(path.source, structuredClone(data), url) };
  };
  // The server refuses every change, so that nothing disappears on the way
  const $api = Object.fromEntries(["get", "post", "put", "patch", "delete"].map((name) => [name, (url, body, options) => ask(name.toUpperCase(), url, body, options)]));
  const shown = new Set();
  const wrapper = mount({ render: () => h("div", h(view, { pluginName: "demo" })) }, {
    attachTo: document.body,
    global: {
      plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false, initialState: structuredClone(state) })],
      provide: { $api },
      stubs: { "font-awesome-icon": true, "router-link": true, "router-view": true, "v-network-graph": graph },
      directives: { tooltip: { mounted: showTooltip, updated: showTooltip } },
      mixins: [{ created() { shown.add(this.$options.__file); } }],
      config: { errorHandler: onError, warnHandler: () => {} },
    },
  });
  await flushPromises();
  await look();
  // A button that says something else, such as "Update" after "Create", is a new one
  const done = new WeakMap();
  const kinds = {};
  const isNew = (element) => done.get(element) !== kindOf(element) && !(kinds[kindOf(element)] >= SYSTEMS.length);
  const seenFields = new WeakSet();
  // Like the text of a search, a choice in a filter hides the rest of its list. So the boxes there stay empty.
  const isFilter = (field) => Boolean(field.closest(".filter-bar"));
  async function fillAll() {
    for (const field of document.body.querySelectorAll("input[type=file]")) if (!seenFields.has(field)) await chooseFile(field);
    document.body.querySelectorAll(FIELDS).forEach(fillIn);
    if (!leavesBoxes) document.body.querySelectorAll("input[type=checkbox]:not(:checked, :disabled)").forEach((box) => getAction(box) || isFilter(box) || box.click());
    for (const list of document.body.querySelectorAll("select:not(:disabled)")) {
      const first = [...list.options].findIndex((option) => !option.disabled);
      if (!list.selectedOptions[0]?.disabled || first < 0) continue;
      list.selectedIndex = first;
      list.dispatchEvent(new Event("change", { bubbles: true }));
    }
    document.body.querySelectorAll("input[type=radio]:not(:disabled)").forEach((radio) => {
      if (radio.name && !document.body.querySelector(`input[name="${radio.name}"]:checked`)) radio.click();
    });
    await flushPromises();
  }
  // The buttons of a window that `opener` has given a new field, for example a row for a command. "Save" can come before
  // "Cancel" or after it. When the first button has closed the window, it is opened again for the other direction.
  async function pressBesideNewFields(opener, isReversed = true) {
    const places = new Set();
    document.body.querySelectorAll("input, textarea").forEach((field) => {
      if (!seenFields.has(field) && !isFilter(field)) places.add(field.closest(".modal, .box, section, tr") ?? document.body);
      seenFields.add(field);
    });
    for (const place of places) {
      const buttons = [...place.querySelectorAll("button")];
      for (const button of isReversed ? buttons.reverse() : buttons) {
        if (!button.isConnected || getAction(button) !== "click") continue;
        await fillAll();
        await press(button, "click");
      }
    }
    if (!isReversed || [...places].every((place) => place.isConnected)) return;
    // The page may have made the button anew
    const again = opener.isConnected ? opener : [...document.body.querySelectorAll(opener.tagName)].find((element) => kindOf(element) === kindOf(opener));
    if (!again || !getAction(again)) return;
    await press(again, getAction(again));
    await pressBesideNewFields(again, false);
  }
  async function press(element, action) {
    // Vue ignores an event on its way up that is not newer than the part
    if (isFilledIn) vi.setSystemTime(Date.now() + 1);
    if (isFocused) element.focus();
    const act = async () => {
      if (["submit", "checkbox"].includes(element.type)) element.click();
      else element.dispatchEvent(new Event(action, { bubbles: true, cancelable: true }));
      // A menu comes a moment later, also for a test that has stopped the clock
      const isThere = action === "mouseenter" && new Promise((resolve) => { setTimeout(resolve, 20); });
      if (isThere && vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(20);
      await isThere;
      await flushPromises();
    };
    await act();
    if (onAction) {
      await onAction(async () => {
        if (element.isConnected && getAction(element) === action) await act();
      }, element);
      await flushPromises();
    }
    await look(element);
  }
  async function readAgain(value) {
    isLater = value;
    for (const isReset of [false, true]) {
      await tellNews(isReset);
      for (const action of [...repeated.values()]) await action();
      // Somebody comes back from another window
      window.dispatchEvent(new Event("focus"));
      await flushPromises();
    }
  }
  async function tryLater(isNewPart) {
    // Vue ignores an event on its way up that is not newer than the part
    vi.setSystemTime(Date.now() + 1);
    for (const field of document.body.querySelectorAll("input[type=text], textarea")) {
      if (!field.value) field.value = "text";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await flushPromises();
    beforeReadAgain();
    await readAgain(true);
    onReadAgain();
    for (const button of document.body.querySelectorAll("button")) {
      if (!isNewPart(button.__vueParentComponent?.type.__file) || !button.isConnected || getAction(button) !== "click") continue;
      button.click();
      await flushPromises();
      await look(button);
    }
    await readAgain(false);
  }
  while (!isOnlyOpened) {
    // Some buttons are off until a field has another value
    if (isFilledIn) await fillAll();
    // Lists first, because a click can close the window that they are in. Then what is folded up, because a click can hide it.
    const parts = [...document.body.querySelectorAll("*")];
    const next = [...document.body.querySelectorAll("option, [aria-expanded=false]"), ...(isFromTheEnd ? parts.reverse() : parts)]
      .find((element) => getAction(element) && isNew(element));
    if (!next) break;
    done.set(next, kindOf(next));
    const before = new Set(shown);
    kinds[kindOf(next)] = (kinds[kindOf(next)] ?? 0) + 1;
    const list = next.closest("select");
    if (list) list.selectedIndex = next.index;
    await press(list ?? next, getAction(next));
    if (isFilledIn) await pressBesideNewFields(next);
    // The buttons may have closed the new part. It is opened again to find what is behind it.
    if (later && shown.size > before.size) {
      await tryLater((file) => !before.has(file));
      done.delete(next);
    }
  }
  if (later && !isOnlyOpened) await tryLater(() => true);
  wrapper.unmount();
  if (later) vi.unstubAllGlobals();
  // The library goes on using the place of its messages until the last one is over. The next page gets a place of its own.
  if ("setDoc" in messages) messages.setDoc(document);
  document.body.innerHTML = "";
  return shown;
}

export function prepare() {
  ["log", "warn", "error"].forEach((name) => vi.spyOn(console, name).mockImplementation(() => {}));
  // "3 hours ago" stays the same during the test
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T12:00:00Z") });
  Element.prototype.scrollIntoView = () => {};
  // Files to download
  HTMLAnchorElement.prototype.click = () => {};
  window.confirm = () => false;
}
