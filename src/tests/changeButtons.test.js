import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { vi } from "vitest";

import CreateEditAbility from "../components/abilities/CreateEditAbility.vue";
import CreateModal from "../components/operations/CreateModal.vue";
import UploadModal from "../components/payloads/UploadModal.vue";
import AgentsView from "../views/AgentsView.vue";
import OperationsView from "../views/OperationsView.vue";
import { useCoreDisplayStore } from "../stores/coreDisplayStore";
import { useOperationStore } from "../stores/operationStore";
import { tryChange, useOnce } from "../utils/saving";
import operationAnswer from "./fixtures/operationAnswer.json";

// The buttons that change something. The tests in changesOnce, failedRequests and refusedChanges find all of them, this file
// has what a single page does with the answer.

const reason = "Not <b>today</b>";
const refusal = { response: { status: 403, data: { error: reason } } };
const noAnswer = Object.assign(new Error("Network Error"), { request: {} });

let $api, wrapper, waiting;

// `lists` has what the server sends, by the end of the address
function open(component, props = {}, lists = {}) {
  waiting = [];
  const send = () => new Promise((resolve, reject) => waiting.push({ accept: (data = {}) => resolve({ status: 200, data }), refuse: () => reject(refusal) }));
  $api = { get: vi.fn(async (url) => ({ data: lists[url.split("/").at(-1)] ?? [] })), ...Object.fromEntries(["post", "put", "patch", "delete"].map((name) => [name, vi.fn(send)])) };
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false });
  wrapper = mount(component, { props, attachTo: document.body, global: { plugins: [pinia], provide: { $api }, stubs: { "router-link": true, "v-network-graph": true }, directives: { tooltip: (element, { value }) => element.setAttribute("data-tooltip", value) } } });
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
async function openOperation(values) {
  const operation = { ...operationAnswer, state: "paused", obfuscator: "plain-text", autonomous: 1, ...values };
  open(OperationsView, {}, { operations: [operation], obfuscators: [{ name: "plain-text" }, { name: "base64" }] });
  await flushPromises();
  useOperationStore().selectedOperationID = operation.id;
  await flushPromises();
  return operation;
}
const changesSent = () => $api.patch.mock.calls.map(([, change]) => change);

const pairs = Object.keys(controls).flatMap((first) => Object.keys(controls).filter((second) => second !== first).map((second) => [first, second]));
test.each(pairs.flatMap((pair) => [[...pair, "in order"], [...pair, "the other way round"]]))(
  "%s and then %s, with the answers %s: the server gets both, and the page shows them before it has read the list again",
  async (first, second, order) => {
    const operation = await openOperation();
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
    expect($api.get).toHaveBeenCalledWith("/api/v2/operations");
    wrapper.vm.$forceUpdate();
    await flushPromises();
    // These two are off once an operation stops
    if (now[1].state === "cleanup") return;
    expect([obfuscatorList().element.value, wrapper.find("#switchManual").element.checked]).toEqual([now[1].obfuscator, now[1].autonomous === 1]);
  }
);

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
