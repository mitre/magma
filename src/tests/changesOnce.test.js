import { createPinia, setActivePinia } from "pinia";
import { vi } from "vitest";

import { explore, fileOf, prepare, views } from "./explore";

// What a person asks for once has to happen once, and to the object that was chosen: a command that is sent twice runs twice.
// The test finds the pages, their buttons and the requests itself. A second PUT, PATCH or DELETE changes nothing more, so
// the first and the last test only look at POST.

const { messages } = vi.hoisted(() => ({ messages: [] }));
vi.mock("bulma-toast", () => ({ toast: ({ message }) => messages.push(message.textContent ?? message) }));
beforeAll(prepare);

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const nameRequest = (url) => url.replace(/^\/(api\/v2\/)?/, "").replace(/(operations|agents\/kill)\/[^/]+/, "$1/*");
const makeRefusal = () => Object.assign(new Error("refused"), { response: { status: 400, data: { error: "refused" } } });

// The parts below are older than this test. An entry has to go when its part is repaired.
const older = {
  twice: [
    "AdversariesView: adversaries",
    // Stops an agent that stops already
    "AgentDetailsModal: agents/kill/*",
    "AgentsView: agents/kill/*",
    "CreateEditAbility: abilities",
    "CreateModal: operations",
    "CreateScheduleModal: schedules",
    "DetailsModal: agents/kill/*",
    // Only asks for a report
    "DownloadModal: operations/*/event-logs",
    "FactSourcesView: sources",
    "LoginView: enter",
    "Navigation: logout",
    // A command that runs again
    "OperationsView: operations/*/potential-links",
    "UploadModal: payloads",
  ],
  // They say "was not created", for example
  claims: {
    AdversariesView: ["AdversariesView: adversaries", "ImportModal: adversaries"],
    ObjectivesView: ["ObjectiveForm: objectives"],
    OperationsView: ["CreateModal: operations"],
    SchedulesView: ["CreateScheduleModal: schedules"],
  },
};

const twice = new Set();
const posts = new Set();
test.each(Object.keys(views))("%s sends nothing twice after a double click", async (file) => {
  for (const isFromTheEnd of [false, true]) {
    let waiting = [];
    const refuse = (method, url) => (method === "GET" ? undefined : new Promise((resolve) => { waiting.push({ method, url, resolve }); }));
    const onAction = async (repeat, element) => {
      if (waiting.length) {
        const first = waiting.length;
        await repeat();
        waiting.forEach(({ method, url }, index) => {
          if (method !== "POST") return;
          const name = `${nameOf(fileOf(element) ?? file)}: ${nameRequest(url)}`;
          posts.add(name);
          if (index >= first) twice.add(name);
        });
      }
      waiting.forEach(({ resolve }) => resolve(makeRefusal()));
      waiting = [];
    };
    await explore(views[file], () => {}, undefined, { refuse, onAction, isFilledIn: true, isFromTheEnd });
  }
}, 300000);

test("only the known parts send something twice after a double click", () => {
  // As many as today. Lower it only with a reason.
  expect(posts.size).toBeGreaterThanOrEqual(16);
  expect([...posts]).toContain("AddPotentialLinkModal: operations/*/potential-links");
  expect([...twice].sort()).toEqual(older.twice);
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
