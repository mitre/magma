import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { vi } from "vitest";

import CreateEditAbility from "../components/abilities/CreateEditAbility.vue";
import CreateModal from "../components/operations/CreateModal.vue";
import UploadModal from "../components/payloads/UploadModal.vue";
import DetailsModal from "../components/agents/DetailsModal.vue";
import AgentDetailsModal from "../components/operations/AgentDetailsModal.vue";
import CommandPopup from "../components/operations/CommandPopup.vue";
import AgentsView from "../views/AgentsView.vue";
import FactSourcesView from "../views/FactSourcesView.vue";
import OperationsView from "../views/OperationsView.vue";
import { useAgentStore } from "../stores/agentStore";
import { useCoreDisplayStore } from "../stores/coreDisplayStore";
import { useOperationStore } from "../stores/operationStore";
import { tryChange, useOnce } from "../utils/saving";
import { addChanges, makeChanges } from "./changesServer";
import operationAnswer from "./fixtures/operationAnswer.json";

// The buttons that change something. The tests in changesOnce, failedRequests and refusedChanges find all of them, this file
// has what a single page does with the answer.

const reason = "Not <b>today</b>";
const refusal = { response: { status: 403, data: { error: reason } } };
const noAnswer = Object.assign(new Error("Network Error"), { request: {} });

let $api, wrapper, waiting;

// `lists` has what the server sends, by the end of the address. `isLive` when it tells the page what has changed.
function open(component, props = {}, lists = {}, isLive = true) {
  waiting = [];
  const send = () => new Promise((resolve, reject) => waiting.push({ accept: (data = {}) => resolve({ status: 200, data }), refuse: () => reject(refusal) }));
  $api = { get: vi.fn(async (url) => ({ data: lists[url.split("/").at(-1)] ?? [] })), ...Object.fromEntries(["post", "put", "patch", "delete"].map((name) => [name, vi.fn(send)])) };
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false });
  wrapper = mount(component, { props, attachTo: document.body, global: { plugins: [pinia], provide: { $api: addChanges($api, isLive && makeChanges()) }, stubs: { "router-link": true, "v-network-graph": true }, directives: { tooltip: (element, { value }) => element.setAttribute("data-tooltip", value) } } });
}
const buttonNamed = (name) => wrapper.findAll("button").find((button) => button.text() === name);
const outside = () => [...document.querySelectorAll(".notification")].map((toast) => toast.textContent);
async function answer(name, data) {
  waiting.splice(0).forEach((request) => request[name](data));
  await flushPromises();
}

beforeEach(() => ["log", "error"].forEach((name) => vi.spyOn(console, name).mockImplementation(() => {})));
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.restoreAllMocks();
  document.querySelectorAll(".notification").forEach((toast) => toast.remove());
});

test.each([
  [refusal, `The operation was not deleted. The server refused this. ${reason}`],
  [noAnswer, "It is not known whether the operation was deleted. The server does not answer."],
])("a change that failed is shown as text, with what is known (%#)", async (error, text) => {
  expect(await tryChange("operation", "deleted", () => Promise.reject(error))).toBe(false);
  expect(outside()).toEqual([text]);
  expect(await tryChange("operation", "deleted", async () => undefined)).toBe(true);
  expect(outside()).toEqual([text]);
});

test("a change is sent once until its answer is there, whatever the answer is", async () => {
  const { once, isSending } = useOnce();
  const answers = [];
  const send = vi.fn(() => new Promise((resolve, reject) => answers.push({ resolve, reject })));
  const first = once(send, "a");
  expect(await once(send, "a")).toBeUndefined();
  once(send, "b");
  expect(send).toHaveBeenCalledTimes(2);
  expect([isSending("a"), isSending("b"), isSending()]).toEqual([true, true, false]);
  answers[0].reject(refusal);
  await expect(first).rejects.toBe(refusal);
  expect([isSending("a"), isSending("b")]).toEqual([false, true]);
  once(send, "a");
  expect(send).toHaveBeenCalledTimes(3);
});

test("only a repeat of the last choice does nothing, until its own answer is there", async () => {
  const { once } = useOnce();
  const answers = [];
  const choose = (choice) => once(() => new Promise((resolve) => answers.push(resolve)), "a", choice);
  for (const choice of ["one", "other", "one", "one"]) choose(choice);
  expect(answers).toHaveLength(3);
  // The answer to the first "one" is not the answer to the last one
  answers[0]();
  await flushPromises();
  choose("one");
  expect(answers).toHaveLength(3);
  answers[2]();
  await flushPromises();
  choose("one");
  expect(answers).toHaveLength(4);
});

test("a double click on Start makes one operation", async () => {
  open(CreateModal, { selectInterval: vi.fn() });
  const { modals } = useCoreDisplayStore();
  modals.operations.showCreate = true;
  await flushPromises();
  await wrapper.find("input").setValue("Look around");
  const start = buttonNamed("Start");
  await start.trigger("click");
  await start.trigger("click");
  expect($api.post).toHaveBeenCalledTimes(1);
  expect(start.classes()).toContain("is-loading");
  await answer("refuse");
  expect(start.classes()).not.toContain("is-loading");
  await start.trigger("click");
  expect($api.post).toHaveBeenCalledTimes(2);
  await answer("accept");
  expect(modals.operations.showCreate).toBe(false);
});

test("a file that was not uploaded stays chosen, and the window open", async () => {
  open(UploadModal);
  const { payloads } = useCoreDisplayStore().modals;
  payloads.showUpload = true;
  await flushPromises();
  const field = wrapper.find("input[type=file]");
  const file = new File(["x"], "tool.sh");
  Object.defineProperty(field.element, "files", { configurable: true, value: [file] });
  await field.trigger("change");
  const upload = wrapper.findAll("footer button").at(-1);
  await upload.trigger("click");
  await answer("refuse");
  expect(outside()).toEqual([`The payload was not uploaded. The server refused this. ${reason}`]);
  expect(payloads.showUpload).toBe(true);
  expect(wrapper.text()).toContain("tool.sh");
  await upload.trigger("click");
  await answer("accept", { payloads: [file.name] });
  expect(payloads.showUpload).toBe(false);
  expect($api.post).toHaveBeenCalledTimes(2);
});

test("the window of an ability closes only when the ability was deleted", async () => {
  open(CreateEditAbility, { ability: { ability_id: "ab-1", name: "Look", executors: [] }, active: true, creating: false });
  await flushPromises();
  const remove = wrapper.findAll("footer button").find((button) => button.text().includes("Delete"));
  await remove.trigger("click");
  await remove.trigger("click");
  expect($api.delete).toHaveBeenCalledTimes(1);
  await answer("refuse");
  expect(outside()).toEqual([`The ability was not deleted. The server refused this. ${reason}`]);
  expect(wrapper.emitted("close")).toBeUndefined();
  await remove.trigger("click");
  await answer("accept");
  expect(wrapper.emitted("close")).toHaveLength(1);
});

test.each([
  ["Remove dead agents", "delete", ["b", "c"], "The whole list of dead agents was not removed."],
  ["Remove all agents", "delete", ["a", "b", "c", "d"], "The whole list of agents was not removed."],
  ["Kill all agents", "post", ["a", "b", "c", "d"], "The whole list of agents was not killed."],
])("%s asks for these agents only, and one message says that some of them stay", async (name, method, paws, text) => {
  const statuses = { a: "alive", b: "dead", c: "dead", d: "pending kill" };
  open(AgentsView, {}, { agents: Object.entries(statuses).map(([paw, status]) => ({ ...operationAnswer.host_group[0], paw, status })) });
  await flushPromises();
  await wrapper.findAll(".dropdown-item").find((item) => item.text() === name).trigger("click");
  expect($api[method].mock.calls.map(([url]) => url.split("/").at(-1)).sort()).toEqual(paws);
  expect(waiting).toHaveLength(paws.length);
  waiting.splice(0).forEach((request, index) => request[index ? "refuse" : "accept"]());
  await flushPromises();
  expect(outside()).toEqual([`${text} The server refused this. ${reason}`]);
});

// The agents that the server was asked for
const paws = (method) => $api[method].mock.calls.map(([url]) => url.split("/").at(-1));
test("all agents are removed while some of them are on their way, and none is asked for twice", async () => {
  const statuses = { a: "alive", b: "dead", c: "dead", d: "alive" };
  open(AgentsView, {}, { agents: Object.entries(statuses).map(([paw, status]) => ({ ...operationAnswer.host_group[0], paw, status })) });
  await flushPromises();
  const choose = (name) => wrapper.findAll(".dropdown-item").find((item) => item.text() === name).trigger("click");
  await wrapper.findAll("tbody .delete")[0].trigger("click");
  expect(paws("delete")).toEqual(["a"]);
  await choose("Remove dead agents");
  expect(paws("delete")).toEqual(["a", "b", "c"]);
  await choose("Remove all agents");
  expect(paws("delete")).toEqual(["a", "b", "c", "d"]);
  await choose("Kill all agents");
  expect(paws("post")).toEqual(["a", "b", "c", "d"]);
  await answer("refuse");
  expect(outside()).toHaveLength(4);
});

test.each([[DetailsModal, "agents", "showDetails"], [AgentDetailsModal, "operations", "showAgentDetails"]])(
  "another agent can be killed while the first one is on its way, and its window stays open (%#)", async (component, page, name) => {
    open(component);
    const store = useAgentStore();
    const windows = useCoreDisplayStore().modals[page];
    windows[name] = true;
    for (const paw of ["a", "b"]) {
      store.selectedAgent = { ...operationAnswer.host_group[0], paw };
      await flushPromises();
      const kill = wrapper.findAll("footer button").find((button) => button.text().includes("Kill"));
      await kill.trigger("click");
      await kill.trigger("click");
    }
    expect(paws("post")).toEqual(["a", "b"]);
    waiting.shift().accept();
    await flushPromises();
    expect(windows[name]).toBe(true);
    await answer("accept");
    expect(windows[name]).toBe(false);
  }
);

test("another ability can be deleted while the first one is on its way, and its window stays open", async () => {
  const makeProps = (ability_id) => ({ ability: { ability_id, name: "Look", executors: [] }, active: true, creating: false });
  open(CreateEditAbility, makeProps("a"));
  for (const id of ["a", "b"]) {
    await wrapper.setProps(makeProps(id));
    await flushPromises();
    await wrapper.findAll("footer button").find((button) => button.text().includes("Delete")).trigger("click");
  }
  expect(paws("delete")).toEqual(["a", "b"]);
  waiting.shift().accept();
  await flushPromises();
  expect(wrapper.emitted("close")).toBeUndefined();
  await answer("accept");
  expect(wrapper.emitted("close")).toHaveLength(1);
});

test("two fact sources can be copied one right after the other", async () => {
  open(FactSourcesView, {}, { sources: ["a", "b"].map((id) => ({ id, name: id, facts: [], rules: [], relationships: [] })) });
  await flushPromises();
  for (const id of ["a", "b"]) {
    await wrapper.find("select").setValue(id);
    await buttonNamed("Duplicate Source").trigger("click");
    await buttonNamed("Duplicate Source").trigger("click");
  }
  expect($api.post).toHaveBeenCalledTimes(2);
});

test("a command can be changed or discarded while its approval is on its way", async () => {
  const link = { ...operationAnswer.chain[0], status: -1, finish: null, output: "False" };
  open(CommandPopup, { link });
  useOperationStore().$patch({ operations: { o: { ...operationAnswer, id: "o", state: "running" } }, selectedOperationID: "o" });
  await flushPromises();
  await buttonNamed("Approve").trigger("click");
  await buttonNamed("Approve").trigger("click");
  await wrapper.find("textarea").setValue("whoami");
  await buttonNamed("Approve").trigger("click");
  await buttonNamed("Discard").trigger("click");
  expect($api.patch.mock.calls.map(([, { status, command }]) => [status, command])).toEqual([[-3, link.command], [-3, "whoami"], [-2, link.command]]);
});

// The controls of an operation that waits: what a person does, and the change that the server gets
const clickOn = (name) => () => wrapper.find(`[data-tooltip="${name}"]`).trigger("click");
const obfuscatorList = () => wrapper.findAll("select").find(({ element }) => [...element.options].some(({ value }) => value === "base64"));
const controls = {
  Obfuscator: [() => obfuscatorList().setValue("base64"), { obfuscator: "base64" }],
  Manual: [() => wrapper.find("#switchManual").setValue(false), { autonomous: 0 }],
  Play: [clickOn("Play"), { state: "running" }],
  "Run one link": [clickOn("Run one link"), { state: "run_one_link" }],
  Stop: [clickOn("Stop"), { state: "cleanup" }],
};
async function openOperation(values, isLive) {
  const operation = { ...operationAnswer, state: "paused", obfuscator: "plain-text", autonomous: 1, ...values };
  const operations = [operation, { ...operation, id: "another", name: "Another" }];
  const lists = { operations, ...Object.fromEntries(operations.map((one) => [one.id, one])), obfuscators: ["plain-text", "base64", "caesar"].map((name) => ({ name })) };
  open(OperationsView, {}, lists, isLive);
  await flushPromises();
  useOperationStore().selectedOperationID = operation.id;
  await flushPromises();
  return operation;
}
const changesSent = () => $api.patch.mock.calls.map(([, change]) => change);

const pairs = Object.keys(controls).flatMap((first) => Object.keys(controls).filter((second) => second !== first).map((second) => [first, second]));
const servers = { "before it has heard of them": true, "before it has read the list again, on a server without live updates": false };
test.each(pairs.flatMap((pair) => ["in order", "the other way round"].flatMap((order) => Object.keys(servers).map((when) => [...pair, order, when]))))(
  "%s and then %s, with the answers %s: the server gets both, and the page shows them %s",
  async (first, second, order, when) => {
    const operation = await openOperation({}, servers[when]);
    $api.get.mockClear().mockImplementation(() => new Promise(() => {}));
    const changes = [first, second].map((name) => controls[name][1]);
    await controls[first][0]();
    await controls[second][0]();
    expect(changesSent()).toEqual(changes);
    // The server takes every field that it gets
    const now = [Object.assign({}, operation, changes[0]), Object.assign({}, operation, ...changes)];
    const answers = waiting.splice(0).map((request, index) => () => request.accept(now[index]));
    for (const send of order === "in order" ? answers : answers.reverse()) {
      send();
      await flushPromises();
    }
    expect(useOperationStore().currentOperation).toEqual(now[1]);
    if (servers[when]) expect($api.get).not.toHaveBeenCalled();
    else expect($api.get).toHaveBeenCalledWith("/api/v2/operations", expect.anything());
    wrapper.vm.$forceUpdate();
    await flushPromises();
    // These two are off once an operation stops
    if (now[1].state === "cleanup") return;
    expect([obfuscatorList().element.value, wrapper.find("#switchManual").element.checked]).toEqual([now[1].obfuscator, now[1].autonomous === 1]);
  }
);

// A control with the values that a person chooses one after the other, and how to read it
const choices = {
  obfuscator: [(value) => obfuscatorList().setValue(value), ["base64", "caesar", "base64"], () => obfuscatorList().element.value],
  autonomous: [(value) => wrapper.find("#switchManual").setValue(value === 1), [0, 1, 0], () => Number(wrapper.find("#switchManual").element.checked)],
  state: [(value) => controls[{ running: "Play", cleanup: "Stop", run_one_link: "Run one link" }[value]][0](), ["running", "run_one_link", "running"], () => useOperationStore().currentOperation.state],
};
test.each(Object.keys(choices))("the last choice for %s counts, also when it is the first one again", async (field) => {
  const [choose, values, read] = choices[field];
  const operation = await openOperation();
  $api.get.mockClear().mockImplementation(() => new Promise(() => {}));
  for (const value of values) await choose(value);
  expect(changesSent()).toEqual(values.map((value) => ({ [field]: value })));
  for (const [index, request] of waiting.splice(0).entries()) {
    request.accept({ ...operation, [field]: values[index] });
    await flushPromises();
  }
  expect(read()).toBe(values.at(-1));
  expect(outside()).toEqual([]);
});

test("a choice that is on its way stays in its control when it is repeated", async () => {
  await openOperation();
  for (const field of ["obfuscator", "autonomous"]) {
    const [choose, [value], read] = choices[field];
    await choose(value);
    // The page has put the control back, because a change before this one was refused
    if (field === "autonomous") wrapper.find("#switchManual").element.checked = true;
    await choose(value);
    await flushPromises();
    expect(read()).toBe(value);
  }
  expect(changesSent()).toEqual([{ obfuscator: "base64" }, { autonomous: 0 }]);
});

test("the controls show what the next operation has, not what was chosen for the one before", async () => {
  await openOperation();
  for (const field of ["obfuscator", "autonomous"]) await choices[field][0](choices[field][1][0]);
  useOperationStore().selectedOperationID = "another";
  await flushPromises();
  expect(["obfuscator", "autonomous"].map((field) => choices[field][2]())).toEqual(["plain-text", 1]);
});

test.each([
  ["Manual", "patch", { state: "running" }],
  ["Stop", "patch", { state: "running" }],
  ["Re-run Operation", "post", { state: "finished" }],
])("%s goes to the operation that was chosen next, too", async (name, method, values) => {
  const { id } = await openOperation(values);
  const press = controls[name]?.[0] ?? clickOn(name);
  await press();
  const [[, first]] = $api[method].mock.calls;
  useOperationStore().selectedOperationID = "another";
  await flushPromises();
  await press();
  expect($api[method]).toHaveBeenCalledTimes(2);
  if (method === "post") expect($api.post.mock.calls[1][1].name).toContain("Another");
  else expect($api.patch.mock.calls).toEqual([[`/api/v2/operations/${id}`, first], ["/api/v2/operations/another", first]]);
});

test("an operation that is Manual can be Autonomous again", async () => {
  await openOperation({ autonomous: 0 });
  await wrapper.find("#switchManual").setValue(true);
  expect(changesSent()).toEqual([{ autonomous: 1 }]);
});

test("every link can run again while another one is on its way", async () => {
  const { chain } = await openOperation({ state: "running" });
  const again = wrapper.findAll('[data-tooltip="Re-run Link"]');
  expect(again.length).toBeGreaterThan(1);
  await again[0].trigger("click");
  await again[1].trigger("click");
  await again[0].trigger("click");
  expect($api.post.mock.calls.map(([, { id }]) => id)).toEqual([chain[0].id, chain[1].id]);
});

test.each([
  ["#switchManual", (control) => control.setValue(!control.element.checked), ({ element }) => element.checked],
  ["select", (control) => control.setValue("base64"), ({ element }) => element.value],
])("the control %s shows what the operation has when a change was refused", async (selector, change, read) => {
  await openOperation({ state: "running" });
  const control = wrapper.findAll(selector).find(({ element }) => element.tagName === "INPUT" || [...element.options].some(({ value }) => value === "base64"));
  const before = read(control);
  await change(control);
  expect(read(control)).not.toBe(before);
  expect($api.patch).toHaveBeenCalledTimes(1);
  await answer("refuse");
  expect(outside()).toEqual([`The operation was not changed. The server refused this. ${reason}`]);
  expect(read(control)).toBe(before);
});
