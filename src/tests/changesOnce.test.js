import { flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { vi } from "vitest";

import { addSecond, explore, fileOf, prepare, views } from "./explore";

// What a person asks for once has to happen once, and to the object that was chosen: a command that is sent twice runs twice.
// The test finds the pages, their buttons and the requests itself.

const { messages } = vi.hoisted(() => ({ messages: [] }));
vi.mock("bulma-toast", () => ({ toast: ({ message }) => messages.push(message.textContent ?? message) }));
beforeAll(prepare);

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const nameRequest = (url) => url.replace(/^\/(api\/v2\/)?/, "").replace("agents/kill", "agents-kill").split("/").map((word, index) => (index % 2 ? "*" : word)).join("/");
const makeRefusal = () => Object.assign(new Error("refused"), { response: { status: 400, data: { error: "refused" } } });

// The parts below are older than this test. An entry has to go when its part is repaired.
const older = {
  twice: [
    "CreateEditAbility: PATCH abilities/*",
    "CreateEditAbility: POST abilities",
  ],
  // They say "was not created", for example
  claims: {
    AdversariesView: ["ImportModal: adversaries"],
    ObjectivesView: ["ObjectiveForm: objectives"],
  },
};

// These may go out twice
const harmless = [
  // Sets the same values once more, which changes nothing. What is typed in between must not be left out.
  "AgentDetailsModal: PATCH agents/*",
  "DetailsModal: PATCH agents/*",
  "SettingsView: PATCH config/*",
  // Only asks for a report
  "DownloadModal: POST operations/*/event-logs",
];

const twice = new Set();
const sent = new Set();
test.each(Object.keys(views))("%s sends nothing twice after a double click", async (file) => {
  // An operation that has ended has other buttons
  for (const [state, isFromTheEnd] of ["running", "paused", "finished"].flatMap((state) => [[state, false], [state, true]])) {
    const answer = (path, data) => JSON.parse(JSON.stringify(data), (key, value) => (key === "state" && value === "running" ? state : value));
    let waiting = [];
    const refuse = (method, url, body) => (method === "GET" ? undefined : new Promise((resolve) => { waiting.push({ method, url, body: JSON.stringify(body), resolve }); }));
    const onAction = async (repeat, element) => {
      if (waiting.length) {
        const first = [...waiting];
        await repeat();
        waiting.forEach((request, index) => {
          const { method, url, body } = request;
          const name = `${nameOf(fileOf(element) ?? file)}: ${method} ${nameRequest(url)}`;
          sent.add(name);
          // A switch that is clicked twice is on and off again. A new object can have the time in its name.
          const isSame = (known) => known.method === method && known.url === url && (method === "POST" || known.body === body);
          if (index >= first.length && first.some(isSame)) twice.add(name);
        });
      }
      waiting.forEach(({ resolve }) => resolve(makeRefusal()));
      waiting = [];
    };
    await explore(views[file], () => {}, undefined, { answer, refuse, onAction, isFilledIn: true, isFromTheEnd });
  }
}, 300000);

test("only the known parts send something twice after a double click", () => {
  // As many as today. Lower it only with a reason.
  expect(sent.size).toBeGreaterThanOrEqual(40);
  expect([...sent]).toContain("AddPotentialLinkModal: POST operations/*/potential-links");
  expect([...twice].sort()).toEqual([...older.twice, ...harmless].sort());
});

// The same button of another row is another choice. A page that waits for the first answer has to show it.
const nameButton = (button) => `${button.tagName} ${button.className} ${button.getAttribute("data-tooltip") ?? button.textContent.trim()}`;
const rowOf = (button) => button.closest("tr, li");
const isOff = (button) => button.matches(":disabled, [aria-disabled=true]");
const beside = new Set();
test.each(Object.keys(views))("%s does not ignore the same button of another row while it waits for an answer", async (file) => {
  const ignored = new Set();
  let waiting = [];
  const refuse = (method, url, body) => (method === "GET" ? undefined : new Promise((resolve) => { waiting.push({ name: `${method} ${nameRequest(url)}`, what: JSON.stringify([url, body]), resolve }); }));
  const onAction = async (repeat, element) => {
    const [first] = waiting;
    const row = rowOf(element);
    const other = first && row?.isConnected && [...row.parentElement.querySelectorAll(element.tagName)].find((button) => rowOf(button) !== row && nameButton(button) === nameButton(element) && !isOff(button));
    if (other) {
      const count = waiting.length;
      vi.setSystemTime(Date.now() + 1);
      other.dispatchEvent(new Event("click", { bubbles: true, cancelable: true }));
      await flushPromises();
      const name = `${nameOf(fileOf(element) ?? file)}: ${first.name}`;
      beside.add(name);
      if (!waiting.slice(count).some(({ what }) => what !== first.what)) ignored.add(name);
    }
    waiting.splice(0).forEach(({ resolve }) => resolve(makeRefusal()));
  };
  for (const isFromTheEnd of [false, true]) await explore(views[file], () => {}, undefined, { answer: addSecond, refuse, onAction, isFilledIn: true, isFromTheEnd });
  expect([...ignored]).toEqual([]);
}, 300000);

test("buttons that send something in several rows were found", () => {
  // As many as today. Lower it only with a reason.
  expect(beside.size).toBeGreaterThanOrEqual(3);
});

// The server takes the first change of a click and refuses the next one
const several = new Set();
test.each(Object.keys(views))("%s tries again only what the server did not take", async (file) => {
  const again = new Set();
  let taken = [];
  let count = 0;
  const refuse = (method, url, body) => {
    if (method === "GET") return undefined;
    count += 1;
    if (count > 1) return makeRefusal();
    taken.push(JSON.stringify([method, url, body]));
    return undefined;
  };
  const onAction = async (repeat, element) => {
    if (count > 1) {
      several.add(nameOf(fileOf(element) ?? file));
      const [first] = taken;
      const [method, url] = JSON.parse(first);
      taken = [];
      count = 0;
      await repeat();
      if (taken.includes(first)) again.add(`${method} ${nameRequest(url)}`);
    }
    taken = [];
    count = 0;
  };
  await explore(views[file], () => {}, undefined, { refuse, onAction, isFilledIn: true });
  await explore(views[file], () => {}, undefined, { refuse, onAction, isFilledIn: true, isFromTheEnd: true });
  expect([...again]).toEqual([]);
}, 300000);

test("the buttons that send several changes were found", () => {
  expect([...several].sort()).toEqual(["AddPotentialLinkModal", "AgentsView"]);
});

test.each(Object.keys(views))("%s does not claim to know what happened when the server does not answer", async (file) => {
  const claims = new Set();
  let asked = [];
  let before = new Set();
  const refuse = (method, url) => {
    if (method === "GET") return undefined;
    if (method === "POST") asked.push(nameRequest(url));
    return Object.assign(new Error("Network Error"), { request: {} });
  };
  const look = (element) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const texts = [...messages.splice(0)];
    while (walker.nextNode()) texts.push(walker.currentNode.data);
    const isClaim = texts.some((text) => !before.has(text) && text.includes("The server does not answer.") && !text.includes("not known"));
    if (asked.length && isClaim) asked.forEach((name) => claims.add(`${nameOf(fileOf(element) ?? file)}: ${name}`));
    asked = [];
    before = new Set(texts);
  };
  await explore(views[file], look, undefined, { refuse, isFilledIn: true });
  await explore(views[file], look, undefined, { refuse, isFilledIn: true, isFromTheEnd: true });
  expect([...claims].sort()).toEqual(older.claims[nameOf(file)] ?? []);
}, 300000);

// The user can choose something else while the server works
const modules = import.meta.glob("../stores/*.js", { eager: true });
test("every change of a click goes to the object that was chosen at the time of the click", async () => {
  const wrong = [];
  let count = 0;
  for (const [file, module] of Object.entries(modules)) {
    for (const useStore of Object.values(module)) {
      const makeStore = () => {
        setActivePinia(createPinia());
        const store = useStore();
        // selectedOperationID and its like, and the object itself in the stores that keep that
        const choose = (id) => Object.entries(store.$state).forEach(([name, value]) => {
          if (!name.startsWith("selected") || Array.isArray(value)) return;
          store[name] = typeof value === "string" ? id : Object.fromEntries(["id", "paw", "adversary_id", "name"].map((key) => [key, id]));
        });
        ["operations", "schedules"].forEach((name) => { if (store[name]) ["first", "second"].forEach((id) => { store[name][id] = { id, name: id }; }); });
        choose("first");
        return { store, choose };
      };
      const names = Object.entries(makeStore().store).filter(([name, value]) => typeof value === "function" && !/^[$_]/.test(name)).map(([name]) => name);
      for (const name of names) {
        const { store, choose } = makeStore();
        const urls = [];
        const change = async (url) => { urls.push(url); choose("second"); return { status: 200, data: {} }; };
        const $api = { get: async () => { choose("second"); return { data: [] }; }, post: change, put: change, patch: change, delete: change };
        const item = { id: "x", name: "x", command: "x" };
        await Promise.resolve().then(() => store[name]($api, [item, item], [item, item], item)).catch(() => {});
        if (urls.length) count += 1;
        if (urls.some((url) => url.includes("second"))) wrong.push(`${file.match(/(\w+)\.js$/)[1]}.${name}`);
      }
    }
  }
  expect(wrong).toEqual([]);
  // As many as today. Lower it only with a reason.
  expect(count).toBeGreaterThanOrEqual(25);
});
