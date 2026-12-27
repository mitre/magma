import { flushPromises, mount } from "@vue/test-utils";
import { toast } from "bulma-toast";
import { createPinia } from "pinia";
import { h } from "vue";
import { vi } from "vitest";

import { showNow } from "@/utils/liveUpdates";
import { explore, isChange, prepare, views } from "./explore";
import { WAIT, makeAgent, makeError, makeLink, makeOperation, makeServer } from "./changesServer";

// What a page shows is what the server has now, also after a change by somebody else, by an agent or by the server itself, and
// whatever goes wrong on the way. The pages ask for changes and load nothing on a timer. The tests find the pages, their
// requests and the fields of the objects themselves, and compare each page with the same page opened anew.
vi.mock("bulma-toast", () => ({ toast: vi.fn() }));

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const CHANGES = "POST /api/v2/changes";
const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const nameRequest = ({ method, url }) => `${method} ${url}`;

prepare();
// The pages that keep up with the server
const asked = {};
for (const [file, view] of Object.entries(views)) {
  await explore(view, () => {}, undefined, { isOnlyOpened: true, refuse: (method, url) => { (asked[nameOf(file)] ??= new Set()).add(`${method} ${url}`); } });
}
const pages = Object.fromEntries(Object.entries(views).map(([file, view]) => [nameOf(file), view]).filter(([name]) => asked[name]?.has(CHANGES)));
const names = Object.keys(pages);

test("the pages were found", () => expect(names).toEqual(["AgentsView", "OperationsView"]));

let server;
let isVisible;
const opened = [];
beforeEach(() => {
  // A menu opens within the next pictures of the screen
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "Date"], now: new Date("2026-12-22T12:00:00Z") });
  isVisible = true;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (isVisible ? "visible" : "hidden"));
  server = makeServer();
});
afterEach(() => {
  opened.splice(0).forEach(close);
  vi.mocked(Object.getOwnPropertyDescriptor(document, "visibilityState").get).mockRestore();
});

const pass = async (time) => {
  await vi.advanceTimersByTimeAsync(time);
  await flushPromises();
};
function setVisible(value) {
  isVisible = value;
  document.dispatchEvent(new Event("visibilitychange"));
}

// The real graph needs a browser that can draw. A click on a host opens the table beside the graph, which has its agents.
const graph = {
  props: ["nodes", "edges", "paths", "eventHandlers"],
  methods: { exportAsSvgText: () => new Promise(() => {}) },
  render() {
    const hosts = Object.entries(this.nodes).map(([id, { agents, ...node }]) => h("i", { class: "host", onClick: () => this.eventHandlers["node:click"]({ node: id }) }, JSON.stringify(node)));
    return h("pre", [hosts, JSON.stringify([this.edges, this.paths])]);
  },
};
async function openPage(name, time = SECOND) {
  const place = document.body.appendChild(document.createElement("div"));
  const page = mount(pages[name], {
    attachTo: place,
    global: {
      plugins: [createPinia()],
      provide: { $api: server.$api },
      stubs: { "font-awesome-icon": true, "router-link": true, "v-network-graph": graph },
      directives: { tooltip: (element, { value }) => element.setAttribute("data-tooltip", value?.content ?? value) },
      config: { errorHandler: (error) => { throw error; }, warnHandler: () => {} },
    },
  });
  page.place = place;
  opened.push(page);
  await pass(time);
  return page;
}
function close(page) {
  page.unmount();
  page.place.remove();
}
const findList = (page) => page.findAll("select").find((list) => list.element.closest(".operations-header"));
async function choose(page, id, time = SECOND) {
  await findList(page)?.setValue(id);
  await pass(time);
}
const button = (page, text) => page.findAll("button").find((found) => found.text() === text);
// `view` is the name on the button of a part of the page
async function openWith(name, id = "op-1", view) {
  const page = await openPage(name);
  await choose(page, id);
  await button(page, view)?.trigger("click");
  await pass(view ? SECOND : 0);
  return page;
}
const status = (page) => page.find("[role=status]").text();
// Everything that a person can see, with the state of each box, list and field
function readElement(element) {
  if (element.nodeType === Node.TEXT_NODE) return element.data.trim();
  // A menu beside the table loads what it shows as soon as somebody opens it: readMenus()
  if (element.nodeType !== Node.ELEMENT_NODE || element.matches(".modal:not(.is-active), [role=status], .v-popper__popper")) return "";
  // A part that was hidden for a while keeps an empty style, and a button tells whether its menu is open
  const names = element.getAttributeNames().filter((name) => !/^data-v-|^(checked|value|aria-describedby|data-popper-shown)$/.test(name) && !(name === "style" && !element.style.length)).sort();
  const words = [element.localName, ...names.map((name) => `${name}=${element.getAttribute(name).replace(" v-popper--shown", "")}`), element.checked, element.value];
  const children = [...element.childNodes].map(readElement).filter(Boolean);
  // An operation of the user can come into the list before another one that is older
  if (element.matches(".operations-header select")) children.sort();
  return [`<${words.filter((word) => word !== undefined).join(" ")}>`, ...children].join("\n");
}
async function read(page) {
  // With the table of the first host
  const host = page.find("i.host");
  if (host.exists()) await host.trigger("click");
  return readElement(page.place);
}
// What stands in the menus of the steps, each opened in its turn
async function readMenus(page) {
  const menus = [];
  for (const menu of page.findAll("#link-table .link-menu")) {
    await menu.trigger("mouseenter");
    await pass(SECOND);
    menus.push([...menu.element.querySelectorAll(".v-popper--shown .v-popper__inner > div")].map(readElement).join("\n"));
    await menu.trigger("mouseleave");
  }
  return menus;
}
// An operation with everything that only its windows show, but for what belongs to the answers about changes
function describeOperation({ links_total, changed_at, ...operation } = {}) {
  const host_group = operation.host_group?.map(({ links, ...agent }) => agent);
  return JSON.stringify(Object.entries({ ...operation, host_group }).sort(([one], [other]) => (one < other ? -1 : 1)));
}
const readOperation = (page) => describeOperation(page.vm.$.setupState.operationStore?.currentOperation);

// What a page shows that is opened now. It shows the same as long as the server has the same.
const fresh = new Map();
async function readFresh(name, id, view) {
  const now = JSON.stringify([name, id, view, server.operations, server.agents, server.reasons]);
  if (!fresh.has(now)) {
    const { onRequest, requests } = server;
    Object.assign(server, { onRequest: () => undefined, requests: [] });
    const page = await openWith(name, id, view);
    fresh.set(now, await read(page));
    close(opened.pop());
    Object.assign(server, { onRequest, requests });
  }
  return fresh.get(now);
}
// Nobody has clicked on the page. Its operation is compared with that of the server, because a new page takes over answers too.
async function expectUpToDate(name, page, what, view) {
  const { value } = findList(page)?.element ?? { value: "" };
  // The open operation stays on the page after somebody else has deleted it, until the person leaves it
  const isDeleted = value !== "" && !server.find("operations", value);
  if (isDeleted) {
    expect(status(page), what).toContain(`The operation "Name of ${value}" was deleted.`);
    await choose(page, "");
  }
  const id = isDeleted ? "" : value;
  expect(await read(page), what).toBe(await readFresh(name, id, view));
  expect(readOperation(page), what).toBe(describeOperation(server.find("operations", id)));
}

describe("each field of an object", () => {
  const isTime = (value) => /^\d{4}-\d\d-\d\dT/.test(value);
  function alter(value) {
    if (Array.isArray(value)) return value.map(alter);
    if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, alter(item)]));
    if (typeof value === "string") return isTime(value) ? value.replace(/^\d{4}/, (year) => Number(year) + 1) : `${value} new`;
    return typeof value === "number" ? value + 1 : typeof value === "boolean" ? !value : value;
  }
  // They tell which object it is, or are lists of other objects, which take their own turn
  const IDS = ["id", "paw", "chain", "host_group", "links"];
  const subjects = {
    "the open operation": () => server.find("operations", "op-1"),
    "another operation": () => server.find("operations", "op-2"),
    "the profile of the open operation": () => server.find("operations", "op-1").adversary,
    "the fact source of the open operation": () => server.find("operations", "op-1").source,
    "a link": () => server.find("operations", "op-1").chain[1],
    "an agent of the operation": () => server.find("agents", "a1"),
    "another agent": () => server.find("agents", "a3"),
  };
  const found = new Set();
  test.each(names.flatMap((name) => Object.keys(subjects).map((subject) => [name, subject])))("%s shows each new value of %s", async (name, subject) => {
    const page = await openWith(name);
    const item = subjects[subject]();
    const readAll = async () => [await read(page), readOperation(page)].join("\n");
    const before = await readAll();
    let changes = 0;
    for (const field of Object.keys(item)) {
      const value = alter(item[field]);
      if (IDS.includes(field) || JSON.stringify(value) === JSON.stringify(item[field])) continue;
      found.add(`${subject}: ${field}`);
      const old = item[field];
      server.change(item, { [field]: value });
      // The graph follows later than the rest
      await pass(6 * SECOND);
      await expectUpToDate(name, page, field);
      if ((await readAll()) !== before) changes += 1;
      server.change(item, { [field]: old });
      await pass(6 * SECOND);
    }
    expect(await readAll()).toBe(before);
    // The page with the agents shows no operation, and the one with the operations only the agents of the open one
    const isOnPage = name === "AgentsView" ? subject.includes("agent") : subject !== "another agent";
    expect(changes > 0).toBe(isOnPage);
  }, 300000);

  test("the fields were found", () => {
    // As many as today. Lower it only with a reason.
    expect(found.size).toBeGreaterThanOrEqual(100);
  });
});

// What can happen on the server while a page is open
const open = () => server.find("operations", "op-1");
const events = {
  "a new step": () => server.addLink(open(), makeLink("op-1-new", "a2")),
  "a result of a step": () => server.change(open().chain[1], { status: 1, output: "False", facts: [] }),
  "a new state": () => server.change(open(), { state: "paused" }),
  "a new reason why a step has no command": () => server.giveReason(open(), "No value yet"),
  "a changed profile": () => server.change(open().adversary, { description: "Changed by somebody else" }),
  "a changed fact source": () => server.change(open().source, { facts: [] }),
  // The answer has only its id, because the source itself has not changed
  "another fact source that was there before": () => {
    open().source = { ...open().source, id: "older", name: "Older" };
    server.change(open(), {});
  },
  "a fact that meets a goal": () => {
    const { goals, ...progress } = open().progress;
    server.change(open(), { progress: { ...progress, goals: goals.map((goal) => ({ ...goal, achieved: true, facts: [...goal.facts, { ...goal.facts[0], value: "one more" }] })) } });
  },
  "a step of another operation": () => server.addLink(server.find("operations", "op-2"), makeLink("op-2-new", "a2")),
  "a result of another operation": () => server.change(server.find("operations", "op-2").chain[0], { status: 1, output: "False" }),
  "a new operation": () => server.add("operations", makeOperation("op-3", server.agents, 3)),
  "a new operation that is gone at once": () => {
    server.add("operations", makeOperation("op-3", server.agents, 3));
    setTimeout(() => server.remove("operations", "op-3"), 2 * SECOND);
  },
  "the end of another operation": () => server.remove("operations", "op-2"),
  "the end of the open operation": () => server.remove("operations", "op-1"),
  "a new agent": () => {
    server.add("agents", makeAgent("a4"));
    server.setGroup(open(), [...open().host_group, server.find("agents", "a4")]);
  },
  "an agent that leaves the operation": () => server.setGroup(open(), open().host_group.slice(1)),
  "a deleted agent": () => server.remove("agents", "a3"),
  "more changes than one answer holds": () => {
    for (let index = 0; index < 120; index += 1) server.addLink(open(), makeLink(`op-1-more-${index}`, "a1"));
    server.remove("operations", "op-2");
  },
  // The page has to notice these by the ids and by the number of steps
  "a step that is not told": () => {
    open().chain.push(makeLink("op-1-new", "a2"));
    server.change(open(), {});
  },
  "an operation and an agent that are not told": () => {
    server.operations.push(makeOperation("op-3", server.agents, 3));
    server.agents.push(makeAgent("a4"));
  },
};

// Opens the page once for each event, which happens after `start`. In the end the page has to show it.
async function tryEvents(name, start, end = async () => {}, view = undefined) {
  for (const [what, happen] of Object.entries(events)) {
    vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
    server = makeServer();
    const page = await start(happen);
    await end(page);
    await expectUpToDate(name, page, what, view);
    close(opened.pop());
  }
}

// What changes nothing that is on the page
const unseen = {
  AgentsView: Object.keys(events).filter((what) => !/a new agent|a deleted agent|and an agent/.test(what)),
  OperationsView: ["a new reason why a step has no command", "a changed profile", "a changed fact source", "another fact source that was there before", "a result of another operation", "a deleted agent"],
};
describe.each(names)("%s shows what has happened", (name) => {
  test("while it was open, within a second", async () => {
    const seen = new Set();
    await tryEvents(name, async (happen) => {
      const page = await openWith(name);
      await pass(7 * SECOND);
      const before = await read(page);
      happen();
      // The server looks every half second. One that is gone at once is there for 2 seconds.
      await pass(SECOND);
      if ((await read(page)) !== before || status(page)) seen.add(happen);
      await pass(9 * SECOND);
      // Everything about another one is there as soon as somebody opens it
      for (const { id } of findList(page) ? server.operations : []) {
        await choose(page, id);
        await expectUpToDate(name, page, `${id} after ${Object.keys(events).find((what) => events[what] === happen)}`);
      }
      return page;
    });
    expect(Object.keys(events).filter((what) => !seen.has(events[what]))).toEqual(unseen[name]);
  }, 120000);

  test("while the results were open", async () => {
    // Only the page with the operations has them
    if (name === "AgentsView") return;
    await tryEvents(name, async (happen) => {
      const page = await openWith(name, "op-1", "Results");
      await pass(7 * SECOND);
      happen();
      // The report is worked out from all steps, so it is loaded only once in 5 seconds
      await pass(7 * SECOND);
      return page;
    }, undefined, "Results");
  }, 120000);

  // Each of the first requests in its turn gets no answer. After a minute the page asks again.
  test.each([["", undefined], [", with the results open", "Results"]])("while a request was never answered%s", async (_, view) => {
    // The window that starts an operation has the groups of the agents
    const readGroups = async (page) => {
      await button(page, "New Operation")?.trigger("click");
      await pass(SECOND);
      return [...page.vm.$.setupState.agentStore.agentGroups];
    };
    const page = await openWith(name, "op-1", view);
    const urls = server.requests.map(nameRequest);
    events["a new state"]();
    await pass(MINUTE);
    const menus = await readMenus(page);
    // As many as today. Lower it only with a reason.
    expect(menus.filter(Boolean).length).toBeGreaterThanOrEqual(name === "AgentsView" ? 0 : 7);
    const groups = await readGroups(page);
    close(opened.pop());
    // As many as today. Lower it only with a reason.
    expect(urls.length).toBeGreaterThanOrEqual(name === "AgentsView" ? 4 : 10);
    const compared = [];
    const lost = [];
    for (const [index, url] of urls.entries()) {
      server = makeServer();
      server.onRequest = () => (server.requests.length === index + 1 ? [10, 24 * 60 * MINUTE] : undefined);
      const page = await openWith(name, "op-1", view);
      events["a new state"]();
      await pass(3 * MINUTE);
      const id = findList(page)?.element.value;
      if (id) compared.push([await readMenus(page), url]);
      else lost.push(url);
      await expectUpToDate(name, page, `${index}: ${url}`, view);
      expect(status(page)).toBe("");
      expect(await readGroups(page), url).toEqual(groups);
      close(opened.pop());
    }
    expect(compared).toEqual(compared.map(([, url]) => [menus, url]));
    // Without these two there was no list to choose from. The page with the agents has none at all.
    if (name === "OperationsView") expect(lost).toEqual([CHANGES, "GET /api/v2/operations"]);
  }, 300000);

  test("on a server that needs a long time for each answer with everything", async () => {
    server.onRequest = (method, url) => (method === "GET" && /\/(operations|agents)(\/[^/]+)?$/.test(url) ? [10, 100 * SECOND] : undefined);
    const page = await openPage(name, 10 * MINUTE);
    await choose(page, "op-1", 10 * MINUTE);
    events["a new state"]();
    await pass(10 * SECOND);
    await expectUpToDate(name, page);
    expect(status(page)).toBe("");
  }, 120000);

  // The page is opened while one of its answers takes 3 seconds: the first request, the second one, and so on. In the middle it happens.
  test.each([["on its way back", [10, 3 * SECOND]], ["on its way to the server", [3 * SECOND, 10]]])("while a request was %s", async (_, times) => {
    await openWith(name);
    const urls = server.requests.map(nameRequest);
    close(opened.pop());
    // The other answers hold no operation and no agent. As many as today, lower it only with a reason.
    const places = urls.flatMap((url, index) => (/\/(changes|operations|agents)\b/.test(url) ? [index] : []));
    expect(places.length).toBeGreaterThanOrEqual(name === "AgentsView" ? 4 : 9);
    for (const index of places) {
      await tryEvents(name, async (happen) => {
        server.onRequest = () => {
          if (server.requests.length !== index + 1) return undefined;
          setTimeout(happen, 1.5 * SECOND);
          return times;
        };
        const page = await openPage(name, 4 * SECOND);
        // It may be gone already
        if (server.find("operations", "op-1")) await choose(page, "op-1");
        await pass(12 * SECOND);
        return page;
      });
    }
  }, 600000);

  test.each([
    ["when the connection breaks", (happen) => { happen(); server.breakConnections(); }, 0],
    ["when the server cannot be reached for a moment", (happen) => { server.isDown = true; server.breakConnections(); happen(); }, 3 * SECOND],
    ["when the server cannot be reached for minutes", (happen) => { server.isDown = true; server.breakConnections(); happen(); }, 5 * MINUTE],
    ["when the server starts again", (happen) => { server.isDown = true; happen(); server.restart(); }, 5 * SECOND],
    ["when the server starts again at once", (happen) => { happen(); server.restart(); }, 0],
    ["while nobody looked", (happen) => { setVisible(false); happen(); }, 10 * MINUTE],
    ["when there is no place to wait", (happen) => { server.hasPlace = false; server.breakConnections(); happen(); }, 6 * SECOND],
    ["when the answer never comes", (happen) => { server.onRequest = (method, url) => (url.endsWith("changes") ? [10 * MINUTE] : undefined); server.breakConnections(); happen(); }, MINUTE],
    ["when a proxy ends each question after 5 seconds", (happen) => {
      server.onRequest = (method, url) => { if (url.endsWith("changes")) setTimeout(server.breakConnections, 5 * SECOND); };
      happen();
    }, MINUTE],
  ])("%s", async (_, disturb, time) => {
    await tryEvents(name, async (happen) => {
      const page = await openWith(name);
      disturb(happen);
      await pass(time);
      Object.assign(server, { isDown: false, hasPlace: true, onRequest: () => undefined });
      setVisible(true);
      return page;
    }, () => pass(75 * SECOND));
  }, 120000);

  test("without live updates", async () => {
    await tryEvents(name, async (happen) => {
      server.onRequest = (method, url) => { if (url.endsWith("changes")) throw makeError(404); };
      const page = await openWith(name);
      happen();
      return page;
    }, () => pass(75 * SECOND));
  }, 120000);
});

describe("a change by the user", () => {
  const store = (page, name) => page.vm.$.setupState[name];
  // Each action of a store that changes an operation or an agent
  const actions = {
    OperationsView: {
      createOperation: (operations) => operations.createOperation(server.$api, { name: "By the user" }),
      rerunOperation: (operations) => operations.rerunOperation(server.$api),
      updateOperation: (operations) => operations.updateOperation(server.$api, "obfuscator", "base64"),
      deleteOperation: (operations) => operations.deleteOperation(server.$api, "op-1"),
      updateLink: (operations) => operations.updateLink(server.$api, 1, "id", operations.currentOperation.chain[1]),
      addManualCommand: (operations) => operations.addManualCommand(server.$api, { paw: "a1" }),
      addPotentialLinks: (operations) => operations.addPotentialLinks(server.$api, [{ paw: "a1" }, { paw: "a2" }]),
      rerunLink: (operations) => operations.rerunLink(server.$api, { paw: "a1" }),
    },
    AgentsView: {
      deleteAgent: (agents) => agents.deleteAgent(server.$api, "a1"),
      killAgent: (agents) => agents.killAgent(server.$api, "a1"),
      saveSelectedAgent: (agents) => {
        agents.selectedAgent = { ...agents.agents[0], group: "By the user" };
        return agents.saveSelectedAgent(server.$api);
      },
    },
  };
  const all = Object.entries(actions).flatMap(([name, list]) => Object.keys(list).map((action) => [name, action]));

  // Something else happens while the answer is on its way back, or before the server gets the change
  test.each(all)("%s shows the end of %s, whatever happens meanwhile", async (name, action) => {
    for (const times of [[10, 3 * SECOND], [3 * SECOND, 10]]) {
      await tryEvents(name, async (happen) => {
        const page = await openWith(name);
        await pass(7 * SECOND);
        server.onRequest = (method, url) => (isChange(method, url) ? times : undefined);
        const isDone = actions[name][action](store(page, name === "AgentsView" ? "agentStore" : "operationStore")).catch(() => {});
        await pass(1.5 * SECOND);
        // Not in the operation that the user has deleted
        if (open()) happen();
        await pass(9 * SECOND);
        await isDone;
        return page;
      });
    }
  }, 120000);

  test.each(all)("%s shows what the server has as soon as it refuses %s", async (name, action) => {
    const page = await openWith(name);
    await pass(7 * SECOND);
    const [id, before] = [findList(page)?.element.value, await read(page)];
    let count = 0;
    server.onRequest = (method, url) => { if (isChange(method, url)) { count += 1; throw makeError(400); } };
    const isDone = actions[name][action](store(page, name === "AgentsView" ? "agentStore" : "operationStore")).catch(() => {});
    await pass(SECOND);
    await isDone;
    expect(count).toBeGreaterThan(0);
    expect([findList(page)?.element.value, await read(page)]).toEqual([id, before]);
    await expectUpToDate(name, page, action);
  });

  // The two that make an operation select it
  const staying = Object.keys(actions.OperationsView).filter((action) => !["createOperation", "rerunOperation"].includes(action));
  test.each(staying)("the late answer to %s leaves alone the operation that was chosen since", async (action) => {
    const page = await openWith("OperationsView");
    server.onRequest = (method, url) => (isChange(method, url) ? [10, 5 * SECOND] : undefined);
    const isDone = actions.OperationsView[action](store(page, "operationStore"));
    await pass(2 * SECOND);
    await choose(page, "op-2");
    await pass(10 * SECOND);
    await isDone;
    expect(findList(page).element.value).toBe("op-2");
    await expectUpToDate("OperationsView", page, action);
  });

  test("the actions were found", () => {
    // Each change that the two stores ask for, but for the reports
    const codes = import.meta.glob("../stores/{agent,operation}Store.js", { eager: true, query: "?raw", import: "default" });
    const found = Object.values(codes).flatMap((code) => code.split(/\n +async (?=\w+\()/).slice(1))
      .filter((code) => /\$api\.(post|put|patch|delete)\(/.test(code)).map((code) => code.match(/^\w+/)[0]);
    // The settings of new agents are no agent, a download changes nothing, and rerunOperation() calls createOperation()
    const others = ["saveConfig", "downloadOperationInfo"];
    expect(found.concat("rerunOperation").sort()).toEqual(all.map(([, action]) => action).concat(others).sort());
  });
});

const findPopup = (page) => page.findAll("#link-1 .link-menu").find((found) => found.text().includes("View Output"));
describe("the output of a step", () => {
  const places = {
    "in its window": { find: (page) => page.find(".modal.is-active"), show: (page) => button(findPopup(page), "View Output").trigger("click"), hide: (page) => page.find(".modal.is-active .modal-background").trigger("click") },
    "beside the table": { find: findPopup, show: (page) => findPopup(page).trigger("mouseenter"), hide: (page) => findPopup(page).trigger("mouseleave") },
  };
  const show = (page, where) => places[where].show(page);
  const hide = (page, where) => places[where].hide(page);
  // The name, the value and the score of the first fact
  const readFact = (page, where) => places[where].find(page).findAll("tbody td").slice(0, 3).map((cell) => cell.text());
  const change = (fields) => ({ facts: [{ ...open().chain[1].facts[0], ...fields }] });

  test.each(Object.keys(places).flatMap((where) => [[where, [10, 3 * SECOND]], [where, [3 * SECOND, 10]]]))("%s has the facts of now, also when they change while an answer is on its way: %j", async (where, times) => {
    await show(await openWith("OperationsView"), where);
    await pass(SECOND);
    const addresses = new Set(server.requests.map(({ url }) => url).filter((url) => url.includes("/links/op-1-1")));
    expect(addresses.size).toBe(2);
    for (const address of addresses) {
      close(opened.pop());
      server = makeServer();
      server.onRequest = (method, url) => (url === address ? times : undefined);
      const page = await openWith("OperationsView");
      await show(page, where);
      await pass(SECOND);
      server.change(open().chain[1], change({ value: "the new value" }));
      // It is there within a second, and the old one never comes back
      for (let count = 0; count < 10; count += 1) {
        await pass(SECOND);
        expect(readFact(page, where)[1], `${address} ${count}`).toBe("the new value");
      }
    }
  }, 120000);

  test.each(Object.keys(places))("%s has the scores of now when it is opened, when it is opened again and after a result of another step", async (where) => {
    const page = await openWith("OperationsView");
    // A later step that uses the fact changes the score, and that is no news about the step that has found it
    const score = (number) => (open().chain[1].facts[0].score = number);
    score(5);
    await show(page, where);
    await pass(SECOND);
    expect(readFact(page, where)[2]).toBe("5");
    await hide(page, where);
    await pass(10 * SECOND);
    score(6);
    await show(page, where);
    await pass(SECOND);
    expect(readFact(page, where)[2]).toBe("6");
    await pass(10 * SECOND);
    score(7);
    server.change(open().chain[2], { status: 1 });
    await pass(SECOND);
    expect(readFact(page, where)[2]).toBe("7");
    // Nothing more when nobody looks at it
    await hide(page, where);
    await pass(10 * SECOND);
    server.requests = [];
    server.change(open().chain[2], { status: 0 });
    await pass(10 * SECOND);
    expect(server.requests.filter(({ url }) => url.includes("/links/"))).toEqual([]);
  });

  test("can be asked for again when there was no answer", async () => {
    const page = await openWith("OperationsView");
    server.onRequest = (method, url) => (url.endsWith("/result") ? [60 * MINUTE] : undefined);
    await show(page, "in its window");
    await pass(2 * MINUTE);
    expect(page.find(".modal.is-active").text()).toContain("Could not be loaded");
    await hide(page, "in its window");
    server.onRequest = () => undefined;
    await show(page, "in its window");
    await pass(SECOND);
    expect(page.find(".modal.is-active").text()).toContain("Output of op-1-1");
  });
});

test("the operation that the user has just made stays selected when an older list arrives after it", async () => {
  const page = await openWith("OperationsView");
  server.onRequest = (method, url) => (nameRequest({ method, url }) === "GET /api/v2/operations" ? [10, 3 * SECOND] : undefined);
  server.restart();
  await pass(SECOND);
  await page.vm.$.setupState.operationStore.createOperation({ ...server.$api, post: async (...question) => {
    const answer = server.$api.post(...question);
    await pass(SECOND);
    return answer;
  } }, { name: "By the user" });
  const { value } = findList(page).element;
  for (let count = 0; count < 10; count += 1) {
    expect([server.find("operations", value).name, findList(page).element.value, status(page)]).toEqual(["By the user", value, ""]);
    await pass(SECOND);
  }
  await expectUpToDate("OperationsView", page);
});

// What the page loads after an answer, and after each change of the open operation
test.each([["Commands", "an agent that leaves the operation", /\/hosts$/], ["Commands", "an operation and an agent that are not told", /\/operations\/op-3$/], ["Results", "a new reason why a step has no command", /\/steps$/]])(
  "%s: after %s the page asks again for what it did not get", async (view, what, address) => {
    for (const refusal of [() => { throw makeError(500); }, () => [60 * MINUTE]]) {
      server = makeServer();
      const page = await openWith("OperationsView", "op-1", view);
      await pass(7 * SECOND);
      let count = 0;
      server.onRequest = (method, url) => (address.test(url) && !(count++) ? refusal() : undefined);
      server.requests = [];
      events[what]();
      server.change(open(), { state: "paused" });
      await pass(2 * MINUTE);
      expect(count).toBeGreaterThan(1);
      expect(server.requests.filter(({ method, url }) => nameRequest({ method, url }) === "GET /api/v2/operations")).toEqual([]);
      await expectUpToDate("OperationsView", page, address, view);
      close(opened.pop());
    }
  }, 120000);

// The person has gone on to the next operation while an answer about the one before was on its way, for example the one for the graph
test.each([
  ["answer", () => [10, 8 * SECOND]],
  ["refusal", async () => { await new Promise((done) => setTimeout(done, 8 * SECOND)); throw makeError(500); }],
])("a late %s about the operation before leaves alone the one that is open", async (_, answerLate) => {
  await openWith("OperationsView");
  const addresses = new Set(server.requests.map(({ url }) => url).filter((url) => url.includes("/op-1")));
  close(opened.pop());
  // As many as today. Lower it only with a reason.
  expect(addresses.size).toBeGreaterThanOrEqual(2);
  for (const address of addresses) {
    server = makeServer();
    server.onRequest = (method, url) => (url === address ? answerLate() : undefined);
    const page = await openWith("OperationsView");
    expect(server.requests.filter(({ url, end }) => url === address && !end), address).toHaveLength(1);
    await choose(page, "op-2");
    vi.mocked(toast).mockClear();
    await pass(30 * SECOND);
    expect(vi.mocked(toast), address).not.toHaveBeenCalled();
    await expectUpToDate("OperationsView", page, address);
    close(opened.pop());
  }
});

// Each part of the page that loads something anew after changes
test.each([["the graph", "Commands", /\/hosts$/], ["the results", "Results", /\/steps$/], ["the facts of a step", "Commands", /\/links\/[^/]+$/]])(
  "%s: a load that fails is not tried again while nobody looks", async (_, view, address) => {
    const page = await openWith("OperationsView", "op-1", view);
    if (view === "Commands") await findPopup(page).trigger("mouseenter");
    await pass(7 * SECOND);
    let count = 0;
    server.onRequest = (method, url) => { if (address.test(url)) { count += 1; throw makeError(500); } };
    events["an agent that leaves the operation"]();
    server.change(open().chain[2], { status: 1 });
    await pass(12 * SECOND);
    expect(count).toBeGreaterThan(1);
    setVisible(false);
    await pass(SECOND);
    server.requests = [];
    await pass(10 * MINUTE);
    expect(server.requests.map(nameRequest)).toEqual([]);
    server.onRequest = () => undefined;
    setVisible(true);
    await pass(MINUTE);
    expect(server.requests.filter(({ url }) => address.test(url)).length).toBeGreaterThan(0);
    if (view === "Commands") expect(findPopup(page).find(".v-popper--shown").exists()).toBe(true);
    await expectUpToDate("OperationsView", page, address, view);
  });

test("an operation that came and went while a whole load was on its way does not stay", async () => {
  const page = await openWith("OperationsView");
  await pass(7 * SECOND);
  server.add("operations", makeOperation("op-3", server.agents, 1));
  server.onRequest = (method, url) => (nameRequest({ method, url }) === "GET /api/v2/operations" ? [10, 6 * SECOND] : undefined);
  // As a part of the page does. The answer still has the operation.
  const isDone = page.vm.$.setupState.operationStore.getOperations(server.$api);
  await pass(SECOND);
  server.onRequest = () => undefined;
  server.remove("operations", "op-3");
  await pass(10 * SECOND);
  await isDone;
  await expectUpToDate("OperationsView", page);
});

describe("the window of an agent", () => {
  const findWindow = (page) => page.find(".modal.is-active");
  async function openFromGraph(page) {
    await page.find(".host").trigger("click");
    await page.find("#agent-list button").trigger("click");
    await pass(SECOND);
    return readElement(findWindow(page).element);
  }

  test("opens from the graph with the values of now, so that saving brings back no old one", async () => {
    const page = await openWith("OperationsView");
    await pass(7 * SECOND);
    server.change(open().host_group[0], { sleep_min: 17, sleep_max: 71, watchdog: 5, group: "Changed" });
    await pass(20 * SECOND);
    const shown = await openFromGraph(page);
    expect(shown).toMatch(/17[^]*71/);
    expect(shown).toBe(await openFromGraph(await openWith("OperationsView")));
  });

  test("changes nothing in the table before it is saved", async () => {
    const page = await openPage("AgentsView");
    const table = page.find("table.is-hoverable");
    const before = readElement(table.element);
    await table.find("tbody tr").trigger("click");
    await pass(SECOND);
    const fields = findWindow(page).findAll("input");
    expect(fields.length).toBeGreaterThanOrEqual(4);
    for (const field of fields) await field.setValue("77");
    await pass(SECOND);
    expect(readElement(table.element)).toBe(before);
  });
});

test("another operation is there at once while the load of the last one hangs", async () => {
  const page = await openPage("OperationsView");
  server.onRequest = (method, url) => (url.endsWith("/operations/op-2") ? [60 * MINUTE] : undefined);
  await choose(page, "op-2");
  server.addLink(open(), makeLink("op-1-new", "a2"));
  await choose(page, "op-1");
  await expectUpToDate("OperationsView", page);
});

describe("what the page sends", () => {
  test("changes one field of an operation, and nothing that somebody else has changed since", async () => {
    const page = await openWith("OperationsView");
    // The page has not heard of it yet
    Object.assign(open(), { state: "paused", obfuscator: "base64" });
    await Promise.all([page.vm.$.setupState.operationStore.updateOperation(server.$api, "autonomous", 0), pass(SECOND)]);
    expect(open()).toMatchObject({ autonomous: 0, state: "paused", obfuscator: "base64" });
  });

  test("has no field that only the answers about changes have", async () => {
    const page = await openWith("OperationsView");
    server.change(open(), { state: "paused" });
    await pass(SECOND);
    const store = page.vm.$.setupState.operationStore;
    const others = Object.keys(store.currentOperation).filter((name) => !(name in open()));
    expect(others).toContain("changed_at");
    const post = vi.fn(() => Promise.resolve({ data: open() }));
    await store.rerunOperation({ ...server.$api, post });
    expect(post).toHaveBeenCalledTimes(1);
    expect(Object.keys(post.mock.calls[0][1]).filter((name) => others.includes(name))).toEqual([]);
  });
});

test("a row of an agent stays where it is while the mouse is in the table", async () => {
  const page = await openPage("AgentsView");
  const table = page.find("table.is-hoverable");
  const rows = () => table.findAll("tbody tr").map((row) => row.find("td").text());
  await table.trigger("mouseenter");
  const before = rows();
  const last = server.find("agents", before.at(-1));
  server.change(last, { last_seen: "2027-01-01T00:00:00Z", group: "Changed" });
  server.add("agents", { ...makeAgent("a0"), last_seen: "2027-01-01T00:00:01Z" });
  server.remove("agents", before[1]);
  await pass(SECOND);
  expect(rows()).toEqual([before[0], before[2], "a0"]);
  expect(table.text()).toContain("Changed");
  await table.trigger("mouseleave");
  expect(rows()).toEqual(["a0", before[2], before[0]]);
  await expectUpToDate("AgentsView", page);
});

test.each(names)("%s starts anew when somebody else has logged in from another tab", async (name) => {
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  await openWith(name);
  await pass(MINUTE);
  expect(reload).not.toHaveBeenCalled();
  Object.assign(server, { access: ["BLUE", "APP"], operations: [], agents: [] });
  await pass(SECOND);
  expect(reload).toHaveBeenCalledTimes(1);
  server.requests = [];
  await pass(10 * MINUTE);
  expect([reload.mock.calls.length, server.requests]).toEqual([1, []]);
  vi.unstubAllGlobals();
});

const sizeOf = (requests) => requests.reduce((sum, { size }) => sum + size, 0);

test("one new result among 500 steps, with a long profile, a long fact source and many facts for a goal, is there within a second, and not everything comes again", async () => {
  server.operations[0] = makeOperation("op-1", server.agents, 500);
  for (const [part, list] of [[open().adversary, "atomic_ordering"], [open().source, "facts"], [open().progress.goals[1], "facts"]]) {
    part[list] = Array.from({ length: 2000 }, () => part[list][0]);
  }
  const page = await openWith("OperationsView");
  await pass(MINUTE);
  server.requests = [];
  server.change(open().chain[499], { pid: "4711", status: 1 });
  await pass(SECOND);
  expect(page.find("#link-499").text()).toContain("4711");
  await pass(10 * SECOND);
  expect(JSON.stringify(open()).length).toBeGreaterThan(500000);
  expect(sizeOf(server.requests)).toBeLessThan(20000);
  await expectUpToDate("OperationsView", page);
}, 120000);

test.each(names)("%s loads nothing more than once in 5 seconds while the server has something new all the time", async (name) => {
  const page = await openWith(name);
  await button(page, "Results")?.trigger("click");
  await pass(10 * SECOND);
  server.requests = [];
  for (let count = 0; count < 100; count += 1) {
    server.addLink(open(), makeLink(`op-1-more-${count}`, "a1"));
    server.change(server.find("agents", "a1"), { privilege: `User ${count}`, last_seen: `2026-01-01T00:01:${10 + (count % 50)}Z` });
    await pass(0.6 * SECOND);
  }
  const loads = Map.groupBy(server.requests.filter(({ url }) => !url.endsWith("changes")), nameRequest);
  const several = [...loads].filter(([, requests]) => requests.length > 1);
  expect(several.map(([request]) => request).sort()).toEqual(name === "AgentsView" ? [] : ["GET /api/v2/operations/op-1/hosts", "GET /api/v2/operations/op-1/steps"]);
  several.forEach(([request, requests]) => {
    const pauses = requests.slice(1).map(({ at }, index) => (at - requests[index].at) / SECOND);
    expect(Math.min(...pauses), request).toBeGreaterThanOrEqual(5);
    expect(requests.length, request).toBeGreaterThan(8);
  });
  // The last change is there too
  await pass(6 * SECOND);
  await button(page, "Commands")?.trigger("click");
  await expectUpToDate(name, page, "in the end");
}, 120000);

test.each(names)("%s asks one small question every 20 seconds while nothing changes", async (name) => {
  await openWith(name);
  await pass(10 * SECOND);
  server.requests = [];
  await pass(10 * MINUTE);
  expect([...new Set(server.requests.map(nameRequest))]).toEqual([CHANGES]);
  expect(server.requests.length).toBeLessThanOrEqual((10 * MINUTE) / WAIT + 1);
  // Without the steps
  expect(Math.max(...server.requests.map(({ size }) => size))).toBeLessThan(10000);
});

test.each(names)("%s notices a connection that is gone without a word, also on a server that waits longer than usual", async (name) => {
  server.wait = 90 * SECOND;
  const page = await openWith(name);
  await pass(10 * MINUTE);
  const isLoad = ({ method }) => method === "GET";
  for (let count = 0; count < 5; count += 1) {
    server.requests = [];
    // The next question gets no answer
    server.onRequest = (method, url) => { if (url.endsWith("changes")) { server.onRequest = () => undefined; return [60 * MINUTE]; } };
    server.change(server.find("agents", "a1"), { group: `group ${count}` });
    await pass(SECOND);
    server.change(server.find("agents", "a1"), { group: `later ${count}`, privilege: `User ${count}` });
    await pass(4 * MINUTE);
    expect(status(page)).toBe("");
    expect(server.requests.filter(isLoad).filter(({ url }) => !/hosts|result/.test(url))).toEqual([]);
    await expectUpToDate(name, page, `break ${count}`);
  }
});

describe.each(names)("%s without live updates", (name) => {
  const list = name === "AgentsView" ? "GET /api/v2/agents" : "GET /api/v2/operations";
  const loads = () => server.requests.filter((request) => nameRequest(request) === list);
  const refuse = (error) => { server.onRequest = (method, url) => { if (url.endsWith("changes")) throw error; }; };

  test.each([
    ["a server that does not know them", makeError(404), "The server answered with error 404."],
    ["a refusal", makeError(403, "Not from here."), "The server refused this. Not from here."],
    ["no answer", Object.assign(new Error("Network Error"), { request: {} }), "The server does not answer."],
  ])("says so and loads again after a while: %s", async (_, error, reason) => {
    refuse(error.message === "Error 404" ? { response: { status: 404, data: "" } } : error);
    const page = await openPage(name, 0);
    // Each load takes longer than the first pauses
    const onRequest = server.onRequest;
    server.onRequest = (method, url) => onRequest(method, url) ?? [10, nameRequest({ method, url }) === list ? 15 * SECOND : 10];
    await pass(SECOND);
    expect(status(page)).toBe(`No live updates. ${reason} This page loads again in 10 seconds.`);
    await pass(6 * MINUTE);
    expect(status(page)).toBe(`No live updates. ${reason} This page loads again in 60 seconds.`);
    // The seconds between the end of a load and the start of the next one
    const pauses = loads().slice(1).map(({ at }, index) => Math.round((at - loads()[index].end) / SECOND));
    expect(pauses).toEqual([10, 20, 40, 60, 60, 60]);
    // It tries them each time, and says nothing more when they are there
    server.onRequest = () => undefined;
    await pass(MINUTE);
    expect(status(page)).toBe("");
    server.requests = [];
    await pass(5 * MINUTE);
    expect(loads()).toEqual([]);
  });

  test.each([["from the beginning", 0], ["after a good start", 3]])("has everything, and loads it again after a while, when no question is answered %s", async (when, minutes) => {
    const silence = (method, url) => (url.endsWith("changes") ? [60 * MINUTE] : undefined);
    if (!minutes) server.onRequest = silence;
    const page = await openPage(name);
    server.onRequest = silence;
    // One question is on its way already. After a good start the page waits longer for an answer, and asks a second time.
    await pass(WAIT + minutes * MINUTE);
    server.requests = [];
    await pass(10 * SECOND);
    expect(status(page)).toMatch(/^No live updates\. The server does not answer\. This page loads again in [124]0 seconds\.$/);
    await expectUpToDate(name, page, when);
    server.requests = [];
    await pass(10 * MINUTE);
    const times = loads().map(({ at }) => at);
    const pauses = times.slice(1).map((at, index) => (at - times[index]) / SECOND);
    expect(pauses.length).toBeGreaterThan(5);
    // 60 seconds, and 10 for the question
    expect(Math.max(...pauses)).toBeLessThan(75);
    // The connection is back
    server.onRequest = () => undefined;
    await pass(75 * SECOND);
    expect(status(page)).toBe("");
  });

  test("says so when nothing is answered any more", async () => {
    const page = await openWith(name);
    server.onRequest = () => [24 * 60 * MINUTE];
    server.breakConnections();
    server.change(open(), { state: "paused" });
    await pass(5 * MINUTE);
    expect(status(page)).toMatch(/^No live updates\. The server does not answer\. This page loads again in \d+ seconds\.$/);
    server.onRequest = () => undefined;
    // The last question can still wait for its answer
    await pass(6 * MINUTE);
    expect(status(page)).toBe("");
    await expectUpToDate(name, page);
  }, 120000);

  test.each(["refuses the questions", "does not answer them"])("shows at once what the user has changed, on a server that %s", async (how) => {
    refuse(makeError(404));
    if (how !== "refuses the questions") server.onRequest = (method, url) => (url.endsWith("changes") ? [60 * MINUTE] : undefined);
    const page = await openPage(name, 3 * MINUTE);
    await choose(page, "op-1");
    server.requests = [];
    if (name === "AgentsView") {
      await page.find("table .delete").trigger("click");
      await pass(SECOND);
      expect(page.text()).not.toContain("host-a1");
    } else {
      server.change(open(), { state: "paused", name: "By somebody else" });
      page.vm.$.setupState.operationStore.updateOperation(server.$api, "state", "running");
      await pass(SECOND);
      expect(page.text()).toContain("By somebody else");
    }
    expect(loads()).toHaveLength(1);
  });
});

test.each(names)("%s asks for nothing while nobody looks at it", async (name) => {
  for (const isLive of [true, false]) {
    server = makeServer();
    if (!isLive) server.onRequest = (method, url) => { if (url.endsWith("changes")) throw makeError(404); };
    await openWith(name);
    setVisible(false);
    await pass(SECOND);
    server.requests = [];
    server.change(open().chain[0], { pid: "4711" });
    await pass(60 * MINUTE);
    expect(server.requests).toEqual([]);
    setVisible(true);
    await pass(SECOND);
    expect(server.requests.length).toBeGreaterThan(0);
    close(opened.pop());
  }
});

test.each(names)("%s says when the login has ended, and asks for nothing more", async (name) => {
  const page = await openWith(name);
  await pass(10 * SECOND);
  server.requests = [];
  server.isLoggedIn = false;
  await pass(SECOND);
  expect(status(page)).toBe("You are not logged in any more. Log in again to see what is new.");
  await pass(60 * MINUTE);
  expect(server.requests).toEqual([]);
  // In another tab
  setVisible(false);
  server.isLoggedIn = true;
  setVisible(true);
  await pass(SECOND);
  expect(status(page)).toBe("");
});

test.each(names)("%s says when too many pages are open, and asks every 5 seconds", async (name) => {
  server.hasPlace = false;
  const page = await openWith(name);
  await pass(10 * SECOND);
  expect(status(page)).toBe("Too many pages are open for live updates. This one asks every 5 seconds.");
  server.requests = [];
  await pass(MINUTE);
  expect(new Set(server.requests.map(nameRequest))).toEqual(new Set([CHANGES]));
  expect(server.requests.length).toBeLessThanOrEqual(12);
  server.hasPlace = true;
  await pass(6 * SECOND + WAIT);
  expect(status(page)).toBe("");
});

// The way back from another window, and the mouse on a list. An open question is left alone: its answer comes at once anyway.
const returns = {
  "from another window": () => window.dispatchEvent(new Event("focus")),
  "to a list of the page": () => showNow(),
};
describe.each(Object.entries(returns))("somebody who comes back %s", (way, comeBack) => {
  const states = { "without live updates": () => { server.onRequest = (method, url) => { if (url.endsWith("changes")) throw makeError(404); }; }, "while too many pages are open": () => { server.hasPlace = false; } };
  test.each(names.flatMap((name) => Object.keys(states).map((state) => [name, state])))("sees on %s at once what is new %s", async (name, state) => {
    states[state]();
    const page = await openWith(name);
    await pass(10 * SECOND);
    expect(status(page)).not.toBe("");
    server.add("agents", makeAgent("a9"));
    server.add("operations", makeOperation("op-9"));
    const before = await read(page);
    comeBack();
    await pass(SECOND / 2);
    expect(await read(page)).not.toBe(before);
  });

  test.each(names)("asks for nothing twice on %s with live updates", async (name) => {
    await openWith(name);
    await pass(10 * SECOND);
    const [{ kinds: [kind] }] = server.requests.filter((request) => nameRequest(request) === CHANGES).map(({ body }) => body);
    server.requests = [];
    for (let count = 0; count < 5; count += 1) comeBack();
    await pass(SECOND / 2);
    const requests = server.requests.map(nameRequest);
    expect(new Set(requests).size).toBe(requests.length);
    // The server tells what is new in this one
    expect(requests).not.toContain(`GET /api/v2/${kind}`);
  });
});

test("the page says that the open operation was deleted, and only when somebody else did it", async () => {
  const page = await openWith("OperationsView");
  server.remove("operations", "op-1");
  await pass(SECOND);
  expect(status(page)).toBe('The operation "Name of op-1" was deleted.');
  // Somebody can be writing a command for it, so it stays until it is left
  expect(findList(page).element.value).toBe("op-1");
  await choose(page, "op-2");
  expect(status(page)).toBe("");
  expect([...findList(page).element.options].map(({ value }) => value)).not.toContain("op-1");
  await button(page, "Delete Operation").trigger("click");
  await page.findAll(".modal.is-active button").at(-1).trigger("click");
  await pass(10 * SECOND);
  expect(server.operations).toEqual([]);
  expect(status(page)).toBe("");
});

describe("what a person has set while something new arrives", () => {
  const buttons = (page) => page.findAll("button").filter(({ element }) => !element.closest(".modal"));
  const isShown = ({ element }) => !element.disabled && !element.closest(".modal:not(.is-active), [style*='display: none'], .operations-header");
  const read = (element) => (/checkbox|radio/.test(element.type) ? element.checked : element.value);
  const found = new Set();
  const findOther = (list) => [...list.options].find((option) => !option.disabled && !option.selected);
  // Another value than the one that is there
  function set(element) {
    if (/checkbox|radio/.test(element.type)) return element.click();
    if (element.matches("select")) element.value = findOther(element).value;
    else element.value = /number|range/.test(element.type) ? "7" : "half a comm";
    return ["input", "change"].forEach((type) => element.dispatchEvent(new Event(type, { bubbles: true })));
  }
  // An agent that somebody has chosen, or an operation that is open, can be gone after the others
  const happenings = Object.entries(events).filter(([what]) => !/the end of|gone|leaves|deleted|more changes|not told/.test(what)).map(([, happen]) => happen);

  test.each(names)("%s keeps each box, list and field", async (name) => {
    const count = buttons(await openWith(name)).length;
    close(opened.pop());
    const lost = [];
    // -1 is the page as it is
    for (let index = -1; index < count; index += 1) {
      for (let number = 0, last = 1; number < last; number += 1) {
        server = makeServer();
        const page = await openWith(name);
        if (index >= 0) await buttons(page)[index].trigger("click");
        await pass(SECOND);
        const fields = page.findAll("input, select, textarea").filter((field) => isShown(field) && (!field.element.matches("select") || findOther(field.element)));
        last = fields.length;
        if (!last) break;
        const [{ element }] = fields.slice(number);
        element.focus();
        set(element);
        await pass(SECOND);
        const title = page.find(".modal.is-active .modal-card-title");
        const place = title.exists() ? title.text() : element.closest("[role=group]")?.getAttribute("aria-label") ?? "page";
        const what = `${name}, ${place}: ${element.localName} ${number}`;
        const value = read(element);
        const isConnected = element.isConnected;
        const hasFocus = document.activeElement === element;
        found.add(what);
        happenings.forEach((happen) => happen());
        await pass(6 * SECOND);
        if (isConnected && !element.isConnected) lost.push(`${what} is gone`);
        else if (read(element) !== value) lost.push(`${what} is ${read(element)}, not ${value}`);
        else if (hasFocus && document.activeElement !== element) lost.push(`${what} has no focus`);
        close(opened.pop());
      }
    }
    expect(lost).toEqual([]);
  }, 300000);

  // As many as today. Lower it only with a reason.
  test("the fields were found", () => expect(found.size).toBeGreaterThanOrEqual(41));
});

test("the windows about an operation that was deleted stay until it is left, and all others stay after it, too", async () => {
  const titles = (page) => page.findAll(".modal.is-active .modal-card-title, #manual-input-command td:first-child").map((title) => title.text());
  const buttons = (page) => page.findAll("button").filter(({ element }) => !element.closest(".modal"));
  const count = buttons(await openWith("OperationsView")).length;
  close(opened.pop());
  const during = {};
  const after = {};
  for (let index = 0; index < count; index += 1) {
    server = makeServer();
    const page = await openWith("OperationsView");
    await buttons(page)[index].trigger("click");
    await pass(SECOND);
    const [title] = titles(page);
    server.remove("operations", "op-1");
    await pass(SECOND);
    if (title) during[title] = titles(page).length ? "open" : "closed";
    // Nothing of it is there for the next operation
    await choose(page, "op-2");
    if (title) after[title] = titles(page).length ? "open" : "closed";
    close(opened.pop());
  }
  expect(new Set(Object.values(during))).toEqual(new Set(["open"]));
  expect(after).toEqual({
    "Start New Operation": "open", "Link Output": "open",
    "Delete Operation?": "closed", "Operation Details": "closed", "Operation Reports": "closed", "New Manual Command": "closed", "Add Potential Links": "closed",
  });
});

// Every page, also one that does not follow the server yet
const viewed = { requests: 0, choices: new Set() };
test.each(Object.keys(views))("%s loads nothing on a timer, and nothing at all after it was left", async (file) => {
  let requests = [];
  const refuse = (method, url) => {
    requests.push(`${method} ${url}`);
    viewed.requests += 1;
    return isChange(method, url) ? new Error("refused") : undefined;
  };
  const again = new Set();
  const look = async () => {
    // What a menu shows is loaded a moment after it was opened
    await pass(SECOND);
    requests = [];
    await pass(10 * MINUTE);
    requests.forEach((request) => again.add(request));
  };
  await explore(views[file], look, undefined, { refuse });
  requests = [];
  await pass(10 * MINUTE);
  expect([...again]).toEqual([]);
  expect(requests).toEqual([]);
}, 300000);

// What a person has opened, chosen or ticked, and the rows that hold the place on the screen. The fields with a text are in openForms.test.js.
const CHOICES = {
  ".modal": (element) => element.classList.contains("is-active"),
  "[aria-pressed], [aria-expanded]": (element) => element.getAttribute("aria-pressed") ?? element.getAttribute("aria-expanded"),
  "input[type=checkbox], input[type=radio]": (element) => element.checked,
  select: (element) => element.value,
  "tbody tr, li": () => true,
  ":focus": () => document.activeElement.className,
};
const findChoices = () => Object.entries(CHOICES).flatMap(([selector, getState]) =>
  [...document.body.querySelectorAll(selector)].map((element) => ({ element, getState, selector, state: getState(element) })));
test.each(Object.keys(views))("%s leaves alone what a person has opened and chosen when there is something new", async (file) => {
  vi.useRealTimers();
  prepare();
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  const lost = new Set();
  let before = [];
  const beforeReadAgain = () => {
    before = findChoices();
    scroll.mockClear();
  };
  const later = (path, data) =>
    JSON.parse(JSON.stringify(data), (key, value) => (["description", "note", "plaintext_command", "pid"].includes(key) && typeof value === "string" ? `${value} new` : value));
  const onReadAgain = () => {
    before.forEach(({ element, getState, selector, state }) => {
      const name = `${nameOf(file)}: ${selector} ${element.id || element.getAttribute("aria-label") || element.className}`;
      viewed.choices.add(name);
      if (!element.isConnected || getState(element) !== state) lost.add(name);
    });
    if (scroll.mock.calls.length) lost.add("the place on the screen");
  };
  await explore(views[file], () => {}, undefined, { later, beforeReadAgain, onReadAgain });
  expect([...lost]).toEqual([]);
}, 300000);

test("the requests and the choices were found", () => {
  // As many as today. Lower them only with a reason.
  expect(viewed.requests).toBeGreaterThanOrEqual(150);
  expect(viewed.choices.size).toBeGreaterThanOrEqual(25);
});
