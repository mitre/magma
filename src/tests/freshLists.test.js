import { vi } from "vitest";

import { useCoreDisplayStore } from "../stores/coreDisplayStore";
import { WAIT } from "./changesServer";
import { NEW, OLD, all, choose, chosen, findButton, makeServer, openApp, pages, pass, prepareApp, press, write } from "./wholeApp";

// A page stays open while somebody else adds something, for example an agent of a new group. A window that is opened then
// has the new one in its lists. What a person has typed or chosen in the window stays, and nothing asks the server on its own.
vi.mock("axios", () => ({ default: { create: () => ({ head: async () => {} }) } }));

let app;
let server;
beforeAll(prepareApp);
beforeEach(() => { server = makeServer(); });
afterEach(() => app.close());

const findWindow = () => document.querySelector(".modal.is-active");
const openWindow = async (label) => { await press(findButton(label)); return findWindow(); };
const closeWindow = () => press(findButton("Cancel", findWindow()));
const listOf = (label) => all(".field.is-horizontal", findWindow()).find((field) => field.querySelector("label").textContent.includes(label)).querySelector("select");
const nameField = () => findWindow().querySelector('input[placeholder="Operation Name"]');
const searchField = () => findWindow().querySelector('input[placeholder="Search for a link..."]');

async function openOperations() {
  app = await openApp(server, "/operations");
  await choose(document.querySelector("#router select"), "first-operation");
}
// A window has its lists at once when it was open before
async function openOnce(...labels) {
  for (const label of labels) {
    await openWindow(label);
    await closeWindow();
  }
}

test("the window for a new operation has what was added since the page was opened", async () => {
  await openOperations();
  server.addNew();
  const text = (await openWindow("New Operation")).textContent;
  expect(["group", "profile", "source", "planner", "obfuscator"].filter((kind) => !text.includes(`${NEW}-${kind}`))).toEqual([]);
});

test("the list of operations has what was added when the window for a new operation is opened", async () => {
  await openOperations();
  server.addNew();
  await openWindow("New Operation");
  // The page hears of it by itself
  await pass(1);
  expect(document.querySelector("#router select").textContent).toContain(`${NEW}-operation`);
  // The one that is on the page stays
  expect(chosen(document.querySelector("#router select"))).toContain("first-operation");
});

test("the window for a potential link has what was added since the page was opened", async () => {
  await openOperations();
  server.addNew();
  const text = (await openWindow("Potential Link")).textContent;
  expect(["agent", "ability"].filter((kind) => !text.includes(`${NEW}-${kind}`))).toEqual([]);
});

// Of each pair of radio buttons the other one, and each box the other way round
const SWITCHES = "input[type=radio], input[type=checkbox]";
async function switchAll(area) {
  for (const field of all(SWITCHES, area).filter((item) => !item.checked)) await press(field);
}
const JITTER = ["3", "9"];
const jitterFields = () => all("input.is-small", findWindow());
const switchedOn = () => all(SWITCHES, findWindow()).filter((field) => field.checked).map((field) => findWindow().querySelector(`label[for="${field.id}"]`).textContent.trim());

// Something is chosen, not only what the window begins with. The server has changed each of these things in the meantime.
async function fillCreate() {
  await write(nameField(), "My name");
  await choose(listOf("Adversary"), "second");
  await choose(listOf("Fact Source"), "second");
  await choose(listOf("Planner"), "second");
  await press(findButton("second-group", findWindow()));
  await press(findButton("second-obfuscator", findWindow()));
  await switchAll(findWindow());
  for (const [index, field] of jitterFields().entries()) await write(field, JITTER[index]);
}
const readCreate = () => [
  nameField().value,
  ...["Adversary", "Fact Source", "Planner"].map((label) => chosen(listOf(label))),
  ...all("button.is-primary", findWindow().querySelector(".modal-card-body")).map((button) => button.textContent.trim()),
  ...switchedOn(),
  ...jitterFields().map((field) => field.value),
];
const SWITCHED = ["Require manual approval", "Don't use default learning parsers", "Auto close operation", "Pause on start", ...JITTER];
const FILLED = ["My name", "second-profile", "second-source", "second-planner", "second-group", "second-obfuscator", ...SWITCHED];
const SENT = { autonomous: 0, use_learning_parsers: false, auto_close: true, state: "paused", jitter: JITTER.join("/") };
const changeAll = () => Object.values(server.lists).flat().forEach((item) => Object.assign(item, { description: "Changed", last_seen: "2026-12-23T12:00:00Z" }));

test("what was typed and chosen for a new operation is there when the window is opened again", async () => {
  await openOperations();
  await openWindow("New Operation");
  await fillCreate();
  await closeWindow();
  changeAll();
  server.addNew();
  await openWindow("New Operation");
  expect(readCreate()).toEqual(FILLED);
});

test("what is typed and chosen for a new operation stays when the server answers late", async () => {
  await openOperations();
  await openOnce("New Operation");
  changeAll();
  server.addNew();
  const release = server.hold();
  await openWindow("New Operation");
  await fillCreate();
  await release();
  expect(readCreate()).toEqual(FILLED);
  // It is also what the server gets
  const post = vi.spyOn(server.$api, "post");
  await press(findButton("Start", findWindow()));
  expect(post).toHaveBeenCalledWith("/api/v2/operations", expect.objectContaining({
    name: "My name", group: "second-group", obfuscator: "second-obfuscator",
    adversary: { adversary_id: "second-id" }, source: { id: "second-id" }, planner: { id: "second-id" }, ...SENT,
  }));
});

// Somebody else has removed what is chosen. Nothing that is out of sight is sent, and no command goes to more agents than before.
const removeSecond = (...kinds) => kinds.forEach((kind) => { server.lists[kind] = server.lists[kind].filter((item) => !JSON.stringify(item).includes("second")); });

test("a chosen thing that is gone is not sent, and the chosen group stays", async () => {
  await openOperations();
  await openWindow("New Operation");
  await fillCreate();
  await closeWindow();
  removeSecond("adversaries", "sources", "planners", "agents");
  await openWindow("New Operation");
  expect(readCreate()).toEqual(["My name", undefined, undefined, undefined, "second-group", "second-obfuscator", ...SWITCHED]);
  const post = vi.spyOn(server.$api, "post");
  await press(findButton("Start", findWindow()));
  expect(post).not.toHaveBeenCalled();
  expect(findWindow().textContent).toContain("The chosen adversary profile and the chosen fact source and the chosen planner cannot be found any more.");
  for (const label of ["Adversary", "Fact Source", "Planner"]) await choose(listOf(label), "first");
  await press(findButton("Start", findWindow()));
  expect(post).toHaveBeenCalledWith("/api/v2/operations", expect.objectContaining({
    group: "second-group", adversary: { adversary_id: "first-id" }, source: { id: "first-id" }, planner: { id: "first-id" },
  }));
});

test("the window of a schedule shows a group that has no agent any more", async () => {
  server.lists.schedules[0].task.group = "left-group";
  app = await openApp(server, "/schedules");
  await press(all("#router tbody tr")[0]);
  expect(findButton("left-group", findWindow()).className).toContain("is-primary");
});

test("no other agent takes the place of the chosen one that is gone", async () => {
  await openOperations();
  await openWindow("Potential Link");
  await fillLink();
  await closeWindow();
  removeSecond("agents");
  await openWindow("Potential Link");
  expect(chosen(listOf("Agent"))).toBe("Select an agent");
});

test("the other lists are new although the server does not give the agents", async () => {
  await openOperations();
  server.addNew();
  const { get } = server.$api;
  server.$api.get = async (url) => { if (url === "/api/v2/agents") throw new Error("No answer"); return get(url); };
  const text = (await openWindow("New Operation")).textContent;
  expect(["profile", "source", "planner", "obfuscator"].filter((kind) => !text.includes(`${NEW}-${kind}`))).toEqual([]);
  await closeWindow();
  expect((await openWindow("Potential Link")).textContent).toContain(`${NEW}-ability`);
});

const fillLink = async () => {
  await choose(listOf("Agent"), "second");
  await choose(listOf("Executor"), "sh");
  await write(searchField(), "ability");
  await choose(listOf("Tactic"), "second");
};
const readLink = () => [chosen(listOf("Agent")), chosen(listOf("Executor")), searchField().value, chosen(listOf("Tactic")), all(".ability", findWindow()).length];
const LINK = ["second-agent - second-paw", "sh", "ability", "second-tactic", 1];

test("what was typed and chosen for a potential link is there when the window is opened again", async () => {
  await openOperations();
  await openWindow("Potential Link");
  await fillLink();
  await closeWindow();
  changeAll();
  server.addNew();
  await openWindow("Potential Link");
  expect(readLink()).toEqual(LINK);
});

test("what is typed and chosen for a potential link stays when the server answers late", async () => {
  await openOperations();
  await openOnce("Potential Link");
  changeAll();
  server.addNew();
  const release = server.hold();
  await openWindow("Potential Link");
  await fillLink();
  await release();
  expect(readLink()).toEqual(LINK);
  // The chosen agent still gets the link
  await press(findWindow().querySelector(".ability"));
  await press(all("footer button.is-primary", findWindow())[0]);
  expect(server.requests.filter((request) => request.startsWith("POST"))).toHaveLength(1);
});

// On a second visit the lists of the first one are there at once, so a person can choose before the page has its first answer
async function comeBack() {
  await openOperations();
  await openOnce("New Operation", "Potential Link");
  await app.go("/planners");
  const release = server.hold();
  await app.go("/operations");
  return release;
}

test("the link goes to the agent that was chosen before the page had its first answer", async () => {
  const release = await comeBack();
  await openWindow("Potential Link");
  await fillLink();
  await press(findWindow().querySelector(".ability"));
  await release();
  const post = vi.spyOn(server.$api, "post");
  await press(all("footer button.is-primary", findWindow())[0]);
  expect(post.mock.calls.map(([, link]) => [link.paw, link.executor.name])).toEqual([["second-paw", "sh"]]);
});

test("no other agent takes the place of one that was chosen before a visit to another page", async () => {
  await openOperations();
  await openWindow("Potential Link");
  await choose(listOf("Agent"), "second");
  await closeWindow();
  await app.go("/planners");
  removeSecond("agents");
  await app.go("/operations");
  await openWindow("Potential Link");
  expect(chosen(listOf("Agent"))).toBe("Select an agent");
});

test("no other agent takes the place of the chosen one that the first answer does not have", async () => {
  const release = await comeBack();
  removeSecond("agents");
  await openWindow("Potential Link");
  await fillLink();
  await release();
  expect(chosen(listOf("Agent"))).toBe("Select an agent");
});

// The second step of the window is open when the agent goes
test("no link is sent when the chosen agent is gone before the page had its first answer", async () => {
  const release = await comeBack();
  await openWindow("Potential Link");
  await fillLink();
  await press(findWindow().querySelector(".ability"));
  removeSecond("agents");
  await release();
  const add = all("footer button.is-primary", findWindow())[0];
  expect(add.disabled).toBe(true);
  await press(add);
  expect(server.requests.filter((request) => request.startsWith("POST"))).toEqual([]);
  expect(findWindow().textContent).toContain("The chosen agent is gone");
  await press(findButton("Back", findWindow()));
  expect(chosen(listOf("Agent"))).toBe("Select an agent");
  expect(findWindow().textContent).not.toContain("The chosen agent is gone");
});

// The rule for both windows and for every kind of thing: what is sent is complete, or nothing is sent
const fillBoth = {
  "New Operation": fillCreate,
  "Potential Link": async () => { await fillLink(); await press(findWindow().querySelector(".ability")); },
};
const namesOf = (value, name = "") => (value && typeof value === "object" ? Object.entries(value).flatMap(([key, part]) => namesOf(part, `${name}.${key}`)) : value === undefined ? [] : [name]);
async function sendWithout(label, ...kinds) {
  const release = await comeBack();
  await openWindow(label);
  await fillBoth[label]();
  removeSecond(...kinds);
  await release();
  const post = vi.spyOn(server.$api, "post");
  await press(all("footer button.is-primary", findWindow())[0]);
  return post.mock.calls.map(([, body]) => namesOf(body).sort());
}
test.each(Object.keys(fillBoth).flatMap((label) => Object.keys(makeServer().lists).map((kind) => [label, kind])))("%s sends nothing incomplete when what was chosen is gone: %s", async (label, kind) => {
  const complete = await sendWithout(label);
  expect(complete).toHaveLength(1);
  app.close();
  server = makeServer();
  // Without these the window says what is gone, and sends nothing
  const needed = { "New Operation": ["adversaries", "sources", "planners"], "Potential Link": ["agents"] };
  expect(await sendWithout(label, kind)).toEqual(needed[label].includes(kind) ? [] : complete);
});

test("the new operation has what was chosen before the page had its first answer", async () => {
  const release = await comeBack();
  await openWindow("New Operation");
  await fillCreate();
  await release();
  expect(readCreate()).toEqual(FILLED);
  const post = vi.spyOn(server.$api, "post");
  await press(findButton("Start", findWindow()));
  expect(post).toHaveBeenCalledWith("/api/v2/operations", expect.objectContaining({
    group: "second-group", adversary: { adversary_id: "second-id" }, source: { id: "second-id" }, planner: { id: "second-id" }, ...SENT,
  }));
});

// The first page reads the list of operations, too, and its answer can come when the page of the operations is open already.
// What was asked for earlier does not take the place of what was asked for later.
const stateOnPage = () => document.querySelector(".control-panel span.has-text-success").textContent.trim().toLowerCase();
async function endOperation() {
  server.lists.operations[0].state = "finished";
  // Until the page has heard of the end
  await pass(1);
}
async function comeWithOldList(changeNow = () => {}) {
  const release = server.holdNext("GET operations");
  await app.go("/");
  changeNow();
  await app.go("/operations");
  return release;
}
test("an old list of operations does not bring back the state from before the end", async () => {
  await openOperations();
  const release = await comeWithOldList();
  await endOperation();
  expect(stateOnPage()).toBe("finished");
  expect(await release()).toBe(true);
  expect(stateOnPage()).toBe("finished");
});

test("an old list of operations does not bring back one that was deleted", async () => {
  await openOperations();
  const release = await comeWithOldList();
  await press(findButton("Delete Operation"));
  server.lists.operations.shift();
  await press(findButton("Delete", findWindow()));
  const names = () => all("option", document.querySelector("#router select")).map((option) => option.text).join();
  expect(names()).not.toContain("first-operation");
  expect(await release()).toBe(true);
  expect(names()).not.toContain("first-operation");
  expect(names()).toContain("second-operation");
});

test("an old list of operations still has what was not there before", async () => {
  await openOperations();
  const release = await comeWithOldList(() => server.addNew());
  await endOperation();
  expect(await release()).toBe(true);
  expect(document.querySelector("#router select").textContent).toContain(`${NEW}-operation`);
});

// The rule for everything on the page of the operations that reads the list, and for every page that a person comes from
const readers = "#router button, #router a";
const askers = new Set();
async function endDuring(name, start) {
  const release = server.holdNext("GET operations");
  await start();
  await endOperation();
  if (!await release()) return;
  await pass(3);
  askers.add(name);
  expect([name, stateOnPage()]).toEqual([name, "finished"]);
}
test("nothing on the page brings back the state from before the end", async () => {
  await openOperations();
  const count = all(readers).length;
  for (let index = 0; index < count; index += 1) {
    app.close();
    server = makeServer();
    await openOperations();
    const opener = all(readers)[index];
    if (opener.disabled || opener.closest(".modal")) continue;
    await endDuring(`${index} ${opener.textContent.trim() || opener.className}`, () => press(opener));
  }
}, 120000);
test.each(pages.filter((page) => page !== "/operations"))("the list of %s does not bring back the state from before the end", async (page) => {
  await openOperations();
  await endDuring(page, async () => { await app.go(page); await app.go("/operations"); });
});
test("what reads the list of operations was found", () => {
  // 13 today: a visit to each other page. The buttons on the page read no list, because the page hears of changes by itself.
  // Lower it only with a reason.
  expect(askers.size).toBeGreaterThanOrEqual(13);
});

test("the window for a new operation shows an objective as it is now", async () => {
  server.lists.adversaries[0].objective = "first-id";
  await openOperations();
  await openWindow("New Operation");
  await choose(listOf("Adversary"), "first");
  expect(findWindow().textContent).toContain("first-objective");
  await closeWindow();
  server.lists.objectives[0].name = "changed-objective";
  expect((await openWindow("New Operation")).textContent).toContain("changed-objective");
});

test("an agent that joins after the page was opened can be chosen for a potential link", async () => {
  server.lists.agents = [];
  await openOperations();
  server.addNew();
  await openWindow("Potential Link");
  await choose(listOf("Agent"), NEW);
  await choose(listOf("Executor"), "sh");
  expect([chosen(listOf("Agent")), chosen(listOf("Executor"))]).toEqual(["third-agent - third-paw", "sh"]);
});

// Without the abilities each step of a profile would look as if its ability were not on this server
test.each([
  ["the page of the profiles", "/adversaries", async () => {}, () => document.querySelector("#adversary-list")],
  ["the window that takes facts from a profile", "/factsources", async () => {
    await choose(document.querySelector("#router select"), "first-source");
    await press(all("button").find((button) => button.textContent.includes("Add Facts from Adversary")));
  }, findWindow],
])("a profile can be chosen when its abilities are there: %s", async (name, path, open, findPlace) => {
  const release = server.holdNext("GET abilities");
  app = await openApp(server, path);
  await open();
  expect(findPlace().textContent).not.toContain("first-profile");
  await release();
  expect(findPlace().textContent).toContain("first-profile");
});

// Only the question for changes is asked again by itself, each time when it has had its answer
test.each(["New Operation", "Potential Link"])("nothing more is asked in the background after the window was opened: %s", async (label) => {
  const readMinute = async () => { server.requests.length = 0; await pass(60); return [...server.requests].sort(); };
  const expected = Array(60000 / WAIT).fill("ASK changes");
  await openOperations();
  expect(await readMinute()).toEqual(expected);
  await openWindow(label);
  expect(await readMinute()).toEqual(expected);
  await closeWindow();
  expect(await readMinute()).toEqual(expected);
});

// The rule for every window of every page. A window that shows both old things of a kind shows a list of them, so it has to
// show the new one too. A page is opened anew for each button, because a window can bring new lists for the next one.
function readTexts(element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode.data);
  return texts.join("\n");
}
const kindsOf = (text) => [...new Set([...text.matchAll(/second-(\w+)/g)].map(([, kind]) => kind))].filter((kind) => text.includes(`${OLD[0]}-${kind}`));
// A line of a table has the name of its object in it
const labelOf = (element) => (element.matches("tr") ? `a ${element.textContent.match(/first-(\w+?)\d*(?=\d )|second-(\w+?)\d*(?=\d )/)?.slice(1).find(Boolean) ?? "line"}` : element.textContent.trim() || element.className);
const lists = new Set();
const countWindows = () => all(".modal.is-active").length;
async function openPage(page) {
  server = makeServer();
  app = await openApp(server, page);
  // Some buttons need something that is chosen first
  for (const list of all("#router select").filter((item) => !item.closest(".modal"))) {
    if ([...list.options].some((option) => option.text.includes("first"))) await choose(list, "first");
  }
  const profile = all("#adversary-list button").find((button) => button.textContent.includes("first"));
  if (profile) await press(profile);
}
test.each(pages)("the windows of %s have what was added since the page was opened", async (page) => {
  await openPage(page);
  const count = all("#router button, #router a, #router tbody tr").length;
  const missing = new Set();
  for (let index = 0; index < count; index += 1) {
    app.close();
    await openPage(page);
    const opener = all("#router button, #router a, #router tbody tr")[index];
    if (!opener || opener.disabled || opener.closest(".modal")) continue;
    const label = labelOf(opener);
    const before = countWindows();
    server.addNew();
    await press(opener);
    if (countWindows() <= before) continue;
    const text = all(".modal.is-active").map(readTexts).join("\n");
    for (const kind of kindsOf(text)) {
      lists.add(`${page} | ${label} | ${kind}`);
      if (!text.includes(`${NEW}-${kind}`)) missing.add(label);
    }
  }
  expect([...missing]).toEqual([]);
}, 120000);

test("the lists in the windows were found", () => {
  // 30 today: ten on the page of the operations, twenty on four other pages. Lower it only with a reason.
  expect(lists.size).toBeGreaterThanOrEqual(30);
});

// The rule for every field of every window: a late first answer does not change what a person has typed or chosen
const FIELDS = "input:not([type=file]), select, textarea";
const findFields = () => all(".modal.is-active").flatMap((area) => all(FIELDS, area)).filter((field) => !field.disabled && !field.readOnly);
const readField = (field) => (field.matches("select") ? chosen(field) : field.matches(SWITCHES) ? field.checked : field.value);
const VALUES = { number: "3", date: "2026-12-24", time: "11:11", "datetime-local": "2026-12-24T11:11" };
async function fillField(field) {
  if (field.matches(SWITCHES)) return undefined;
  if (!field.matches("select")) return write(field, VALUES[field.type] ?? "second");
  const option = [...field.options].findLast((item) => !item.disabled);
  return option && choose(field, option.text);
}
async function fillAll() {
  for (let place = 0; place < findFields().length; place += 1) await fillField(findFields()[place]);
  for (const area of all(".modal.is-active")) await switchAll(area);
  return findFields().map(readField);
}
const filled = new Set();
test.each(pages)("the windows of %s keep what was typed and chosen before the page had its first answer", async (page) => {
  const openers = "#router button, #router a, #router tbody tr";
  const comeBackTo = async (index) => {
    await openPage(page);
    // The window was open at the first visit, so it has its lists at once
    const opener = all(openers)[index];
    if (opener && !opener.disabled && !opener.closest(".modal")) await press(opener);
    useCoreDisplayStore().$reset();
    await app.go(page === "/planners" ? "/contacts" : "/planners");
    const release = server.hold();
    await app.go(page);
    return release;
  };
  await comeBackTo();
  const count = all(openers).length;
  const lost = new Set();
  for (let index = 0; index < count; index += 1) {
    app.close();
    const release = await comeBackTo(index);
    const opener = all(openers)[index];
    if (!opener || opener.disabled || opener.closest(".modal")) continue;
    const label = labelOf(opener);
    const before = countWindows();
    await press(opener);
    if (countWindows() <= before) continue;
    const values = await fillAll();
    values.forEach((_, place) => filled.add(`${page} | ${label} | ${place}`));
    await release();
    if (JSON.stringify(findFields().map(readField)) !== JSON.stringify(values)) lost.add(label);
  }
  expect([...lost].sort()).toEqual([]);
}, 120000);

// The two windows of the operations keep everything, also a field that is added to them later
test.each(["New Operation", "Potential Link"])("every field is as it was left when the window is opened again: %s", async (label) => {
  await openOperations();
  await openWindow(label);
  const start = findFields().map(readField);
  const values = await fillAll();
  expect(values.filter((value, place) => value === start[place])).toEqual([]);
  await closeWindow();
  changeAll();
  await openWindow(label);
  expect(findFields().map(readField)).toEqual(values);
});

test("the fields in the windows were found", () => {
  // 72 today, on six pages. The filters of an operation are above its table now and no window any more: keptFilters.test.js.
  // Lower it only with a reason.
  expect(filled.size).toBeGreaterThanOrEqual(72);
});
