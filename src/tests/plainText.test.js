import { flushPromises, mount } from "@vue/test-utils";
import FloatingVue, { options, vTooltip } from "floating-vue";
import { createPinia } from "pinia";
import VNetworkGraph from "v-network-graph";
import { vi } from "vitest";
import { RouterLink } from "vue-router";
import objects from "./fixtures/serverObjects.json";
import stepsAnswer from "./fixtures/stepsAnswer.json";

// The texts of agents, facts, links and files stay text on every page. The test server puts a marker into each of
// them. The test opens every page of the router, fills its fields, presses the buttons it finds, and opens the tooltips
// and the charts. A marker that becomes an element was taken for page markup.
const marker = "<b data-marker>x</b>";

const $api = vi.hoisted(() => ({}));
const charts = vi.hoisted(() => []);
// router.js makes its own connection to the server
vi.mock("axios", () => ({ default: { create: () => $api } }));
// The real charts instead of those of setup.js. They draw with SVG, because the test browser has no canvas.
vi.mock("echarts", async (importOriginal) => {
  const { init } = await importOriginal();
  return { init: (element) => charts[charts.push(init(element, null, { renderer: "svg", width: 200, height: 200 })) - 1] };
});

const files = import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**"], { query: "?raw", import: "default", eager: true });
const source = Object.values(files).join("\n");
// A page compares some words, such as "running", with its own. Marked, they would hide a part of the page.
// Each answer of the server asks for the same texts again, and the source is long
const answersOfSource = new Map();
function isCompared(text) {
  if (!answersOfSource.has(text)) answersOfSource.set(text, source.includes(`"${text}"`) || source.includes(`'${text}'`));
  return answersOfSource.get(text);
}
const compared = new Set();
const isTime = (text) => /^\d{4}-\d\d-\d\dT[\d:]+Z$|^[\d* ]+$/.test(text);

const marked = new Set();
const shown = new Set();
// The words of the pages around some of these texts
const sentences = new Set();
const awaited = ["Values in the fact source count too", "Limits: 20 steps, 60 minutes"];
// For each page, the marked texts that were seen on it, without those of the menu
const shownInPage = {};
let server;

function mark(value) {
  if (typeof value === "string") {
    if (!value) return value;
    if (!server.marksAll && isCompared(value)) compared.add(value);
    if (!server.marksAll && (isCompared(value) || isTime(value))) return value;
    // A command names its variables. They are marked like the facts, so that a page finds the values for them
    const text = value.replace(/#{(\w+\.[\w.]+)}/g, `#{$1${marker}}`);
    marked.add(text);
    return text + marker;
  }
  if (Array.isArray(value)) return value.map(mark);
  return value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mark(item)])) : value;
}

// serverObjects.json has each kind of object once, as Caldera 5.4 sends it, with a text in every field that takes one
const { ability, adversary, agent, contact, host, link, mainConfig, objective, planner, plugin } = objects;
const chain = [link, objects.waitingLink].map((item) => ({ ...item, ability, executor: ability.executors[0] }));
const operation = { ...objects.operation, adversary, planner, source: objects.source, objective, chain, host_group: [agent] };
const otherHost = { ...host, host: host.reachable_hosts[0], reachable_hosts: [] };
const output = { stdout: "standard output", stderr: "standard error" };
const payloadPaths = [`data/payloads/${objects.payload}`, "plugins/some-plugin/payloads/plugin-payload.txt"];
const lists = {
  abilities: [ability],
  adversaries: [adversary],
  agents: [agent],
  contactlist: [contact],
  objectives: [objective],
  obfuscators: [objects.obfuscator],
  operations: [operation],
  payloads: payloadPaths.map((path) => path.split("/").at(-1)),
  planners: [planner],
  plugins: [plugin, { ...plugin, name: "disabled-plugin", enabled: false }],
  schedules: [{ id: "schedule-id", schedule: "0 0 1 1 *", task: operation }],
  sources: [objects.source],
};
const answers = [
  [/^health$/, () => mark(objects.health)],
  [/^config\/agents$/, () => mark(objects.agentConfig)],
  [/^config\/main$/, () => mark(mainConfig)],
  // The contacts with a report, by their names in capitals
  [/^contacts$/, () => [mark(contact.name).toUpperCase()]],
  [/^contacts\/./, () => mark([objects.contactReport])],
  [/^deploy_commands\/./, () => mark({ abilities: [objects.deployCommand], app_config: mainConfig })],
  [/^facts\/./, () => mark({ found: [objects.fact] })],
  [/^operations\/.+\/hosts$/, () => mark({ agents: { agent }, hosts: { host, otherHost } })],
  [/^operations\/.+\/steps$/, () => mark(stepsAnswer)],
  [/^operations\/.+\/result$/, () => ({ link: mark(chain[0]), result: btoa(JSON.stringify(mark(output))) })],
  [/^exfil_files$/, () => ({ [mark("agent-folder")]: { [mark("operation-folder")]: { [mark("file-name")]: mark("/folder/file-name") }, [mark("other-file")]: mark("/other-file") } })],
  [/^\/(enter|logout)$/, () => ""],
];
const unanswered = new Set();

function answer(url, { params = {} } = {}) {
  const path = decodeURIComponent(url).replace(/^\/api\/v2\//, "");
  if (path === "payloads" && params.add_path) return mark(payloadPaths);
  if (lists[path]) return mark(lists[path]);
  const [, give] = answers.find(([pattern]) => pattern.test(path)) ?? [];
  const [item] = lists[path.split("/")[0]] ?? [];
  if (!give && !item) unanswered.add(url);
  return give ? give() : mark(item);
}

const refusal = { response: { status: 400, data: {} } };
async function change(url, body, settings) {
  // Nothing changes while the page is open
  if (url === "/api/v2/changes") {
    if (body.since) await new Promise((_, reject) => { settings.signal.addEventListener("abort", () => reject(new Error("canceled"))); });
    return { data: { cursor: "first", reset: true } };
  }
  if (server.refuses) {
    refusal.response.data.error = mark("The reason of the server.");
    throw refusal;
  }
  if (url === "/api/v2/payloads") return { data: { payloads: mark(["new-payload.txt"]) } };
  // A new object comes back as one object, not as a list
  return { status: 200, data: [answer(url)].flat()[0] };
}
Object.assign($api, { get: async (url, settings) => ({ status: 200, data: answer(url, settings) }), post: change, put: change, patch: change, delete: change });

// What the test browser does not have
Object.assign(window, { ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, isSecureContext: true, scrollTo() {} });
Object.assign(URL, { createObjectURL: () => "blob:", revokeObjectURL() {} });
Object.assign(navigator, { clipboard: { async writeText() {} } });
Element.prototype.scrollIntoView = () => {};
SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 1, height: 1 });
HTMLCanvasElement.prototype.getContext = () => ({ measureText: ({ length }) => ({ width: length }) });
HTMLAnchorElement.prototype.click = () => {};
options.themes.tooltip.delay = 0;

const { default: App } = await import("../App.vue");
const { default: router } = await import("../router.js");
const pages = router.getRoutes().filter(({ components }) => components);

// The settings of the browser before anybody has changed one
const { useCoreStore } = await import("../stores/coreStore.js");
const coreStore = useCoreStore(createPinia());
coreStore.getUserSettings();
const firstSettings = JSON.stringify(coreStore.userSettings);

const all = (selector) => [...document.querySelectorAll(selector)];
const madeElements = [];
const popups = new Set();
const watcher = new MutationObserver((changes) => {
  for (const node of changes.flatMap(({ addedNodes }) => [...addedNodes])) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    if (node.matches(".notification")) popups.add(node.textContent);
    if (node.matches("[data-marker]") || node.querySelector("[data-marker]")) madeElements.push((node.parentElement ?? node).textContent);
  }
});

// A file that somebody chooses to upload, or to import as a profile
const chosenFile = new File([JSON.stringify({ name: `chosen profile${marker}`, atomic_ordering: [ability.ability_id] })], `chosen-file${marker}.yml`);

function fillField(field) {
  if (field.type === "file") {
    Object.defineProperty(field, "files", { value: [chosenFile], configurable: true });
    field.dispatchEvent(new Event("change", { bubbles: true }));
  } else if (field.type === "checkbox") {
    if (!field.checked) field.click();
  } else if (field.matches("select")) {
    const choice = [...field.options].findLast((option) => !option.disabled);
    if (choice && field.selectedIndex <= 0) choice.selected = true;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  } else if (/^text/.test(field.type) && !isTime(field.value)) {
    // The only field that takes no text is the one for the time of a schedule
    field.value = field.placeholder.startsWith("* * * * *") ? "0 0 1 1 *" : field.value + marker;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

// Fills each field, and once more when a window has emptied it
const fillings = new WeakMap();
async function fillFields() {
  for (const field of all("input, textarea, select").filter((field) => !field.disabled && !field.closest("#navigation"))) {
    const count = fillings.get(field) ?? 0;
    if (count > 1 || (count && field.value)) continue;
    fillings.set(field, count + 1);
    fillField(field);
  }
  await flushPromises();
}

// Vue keeps the component and the listeners of an element on the element
const findFile = (element) => element.__vueParentComponent?.type.__file?.split("/").at(-1);
function findListener(element, event = "onClick") {
  const key = Object.getOwnPropertySymbols(element).find(({ description }) => description === "_vei");
  return element[key]?.[event]?.value;
}
// The same button in another line of a list, or with another number, is not pressed again
const nameOf = (element) =>
  [
    findFile(element),
    element.textContent.trim().replace(/\d+/g, "0") || element.className,
    findListener(element),
    // What folds something up is another button when it unfolds it
    [element, ...element.children].find((part) => part.hasAttribute("aria-expanded"))?.getAttribute("aria-expanded"),
  ].join(" | ");

const findButtons = (page) =>
  all("body *").filter(
    (element) =>
      findListener(element) && !element.matches("a[href]") && (page === "home" || !element.closest("#navigation"))
  );

// For each table of the pages, the most lines that were seen in it
const tables = {};
function collectShown() {
  const page = router.currentRoute.value.name;
  const read = (area) => [document.querySelector(area)?.textContent, ...all(`${area} input, ${area} textarea`).map(({ value }) => value)].join("\n");
  const [everywhere, inPage] = [read("body"), read("#router")];
  for (const value of marked) {
    if (everywhere.includes(value + marker)) shown.add(value);
    if (inPage.includes(value + marker)) shownInPage[page]?.add(value);
  }
  awaited.filter((sentence) => everywhere.includes(sentence)).forEach((sentence) => sentences.add(sentence));
  for (const table of all("#router tbody")) {
    const name = [page, findFile(table), table.parentElement.querySelector("thead")?.textContent].join(" | ");
    tables[name] = Math.max(tables[name] ?? 0, table.children.length);
  }
}

// A menu that opens under the mouse opens a moment later. Each one is looked at once.
const opened = new WeakSet();
async function lookUnderTheMouse() {
  for (const element of all("#router *").filter((one) => !opened.has(one) && findListener(one, "onMouseenter"))) {
    opened.add(element);
    element.dispatchEvent(new MouseEvent("mouseenter"));
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    await flushPromises();
    collectShown();
    element.dispatchEvent(new MouseEvent("mouseleave"));
  }
}

async function look() {
  await flushPromises();
  all(".v-popper--has-tooltip").forEach((element) => element.dispatchEvent(new Event("mouseenter")));
  for (const chart of charts) {
    const [{ data = [] } = {}] = chart.getOption()?.series ?? [];
    data.forEach((_, dataIndex) => {
      chart.dispatchAction({ type: "showTip", seriesIndex: 0, dataIndex });
      collectShown();
    });
  }
  await flushPromises();
  collectShown();
  await lookUnderTheMouse();
}

let wrapper;
async function openPage(page) {
  // Only somebody who is not logged in sees the login page
  $api.head = async () => { if (page.name === "login") throw refusal; };
  await router.push(page);
  localStorage.setItem("calderaUserSettings", firstSettings);
  wrapper = mount(App, {
    attachTo: document.body,
    global: {
      plugins: [createPinia(), router, FloatingVue, VNetworkGraph],
      directives: { tooltip: vTooltip, focus: {} },
      stubs: { "router-link": RouterLink },
      provide: { $api },
      // Other faults of a page are not the subject here. A page or a table that stays empty is noticed by the last test.
      config: { errorHandler() {} },
    },
  });
  await look();
}
function closePage() {
  wrapper.unmount();
  charts.length = 0;
  all(".notification").forEach((popup) => popup.remove());
}

// Presses each button of a page once. A button can be gone before its turn, because its window was closed or its object
// deleted. Then the page is opened again, and the buttons that led to it are pressed again. Gives back what was not pressed.
async function pressButtons(page, limit) {
  const seen = new Set();
  // For each button that could be pressed, the button that was pressed before it appeared
  const openers = new Map();
  const pressed = new Set();
  const tried = new Set();
  let last;
  let count = 0;
  const find = (isWanted) => findButtons(page.name).find((button) => !button.disabled && isWanted(nameOf(button)));

  async function prepare() {
    await fillFields();
    for (const button of findButtons(page.name)) {
      const name = nameOf(button);
      seen.add(name);
      if (!button.disabled && !openers.has(name)) openers.set(name, last);
    }
  }
  async function press(button) {
    if (!button) return;
    last = nameOf(button);
    count += 1;
    pressed.add(last);
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await look();
    if (router.currentRoute.value.name !== page.name) await router.push(page);
    await prepare();
  }
  async function reach(name) {
    if (openers.get(name)) await reach(openers.get(name));
    await press(find((found) => found === name));
  }

  await openPage(page);
  await prepare();
  while (count < limit) {
    const button = find((name) => !pressed.has(name));
    const missed = [...openers.keys()].find((name) => !pressed.has(name) && !tried.has(name));
    if (button) {
      await press(button);
    } else if (missed) {
      tried.add(missed);
      closePage();
      await openPage(page);
      last = undefined;
      await prepare();
      await reach(missed);
    } else {
      break;
    }
  }
  return [...seen].filter((name) => !pressed.has(name));
}

// Some pages do not catch a refusal of the server. That is not the subject here either.
const listeners = process.listeners("unhandledRejection");
const ignoreRefusals = (error, promise) => error === refusal || listeners.forEach((listener) => listener(error, promise));

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  process.removeAllListeners("unhandledRejection").on("unhandledRejection", ignoreRefusals);
  watcher.observe(document, { childList: true, subtree: true });
});
afterEach(closePage);
afterAll(() => {
  process.removeListener("unhandledRejection", ignoreRefusals);
  listeners.forEach((listener) => process.on("unhandledRejection", listener));
  vi.restoreAllMocks();
});

// The buttons that nobody can press today
const neverEnabled = {
  // This page does not ask for the adversaries, so its window has none to choose
  "fact sources": ["AddAbilitiesFromAdversaryModal.vue | Select 0 Abilities"],
  // These have other words as soon as something is chosen: "Add 1 use" and "Add 2 Potential Links"
  adversaries: ["KnownValues.vue | Add uses"],
  operations: ["AddPotentialLinkModal.vue | Add 0 Potential Link"],
};

describe.each([
  ["a server that accepts all changes", { presses: 300 }],
  ["a server that refuses all changes", { presses: 300, refuses: true }],
  ["a server that marks every word", { presses: 0, marksAll: true }],
])("the pages with %s", (_, kind) => {
  test.each(pages)("$path shows texts as text", async ({ name, path }) => {
    server = kind;
    shownInPage[name] ??= new Set();
    const params = Object.fromEntries([...path.matchAll(/:(\w+)/g)].map(([, key]) => [key, mark("some-name")]));
    const missed = await pressButtons({ name, params }, kind.presses);
    expect(madeElements.splice(0)).toEqual([]);
    if (kind.presses) expect(missed.map((button) => button.split(" | ").slice(0, 2).join(" | "))).toEqual(neverEnabled[name] ?? []);
  }, 240000);
});

test("the pages asked only for what the test server knows, and showed the texts", () => {
  expect([...unanswered]).toEqual([]);
  expect(pages.length).toBeGreaterThanOrEqual(17);
  // These three pages show no text of the server
  expect(Object.keys(shownInPage).filter((page) => !shownInPage[page].size)).toEqual(["Plugin", "login", "NotFound"]);
  expect(Object.keys(tables).filter((name) => !tables[name])).toEqual([]);
  // 20 tables, 113 texts and 8 pop-ups with a marker today. A page may lose a few.
  expect(Object.keys(tables).length).toBeGreaterThanOrEqual(18);
  expect(shown.size).toBeGreaterThanOrEqual(108);
  expect([...popups].filter((text) => text.includes(marker)).length).toBeGreaterThanOrEqual(7);
});

// Each part of a page that shows such a text only in some cases, with the text that this server has for it
test("the parts that need a certain answer were on the screen", () => {
  const [found] = operation.progress.goals.flatMap(({ facts }) => facts);
  const [reason] = stepsAnswer.steps.flatMap(({ not_run }) => not_run);
  const parts = { operations: [operation.stopped_because, found.value, reason.text], adversaries: [objects.source.facts[0].value] };
  for (const [page, texts] of Object.entries(parts)) expect(texts.filter((text) => !shownInPage[page].has(text))).toEqual([]);
  expect(awaited.filter((sentence) => !sentences.has(sentence))).toEqual([]);
});

// A sample that is also a word in the code of a page stays without a marker. These are such words in Caldera itself;
// another sample in this list needs a value of its own in serverObjects.json.
test("only the words that a page compares are left without a marker", () => {
  const words = ["==", "DENY", "IMPORTED", "LEARNED", "RED", "SEEDED", "True", "User", "alive", "fieldmanual", "linux", "plain-text", "running", "sh"];
  // The states and reasons in the answer for the steps of an operation
  words.push("-1", "0", "detected", "done_not_checked", "failed", "finished", "not_detected", "not_needed", "recorded", "step", "timed_out", "timeout", "unknown", "value_missing", "worked");
  expect([...compared].sort()).toEqual(words.sort());
});
