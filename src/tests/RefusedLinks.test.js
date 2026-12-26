import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { toast } from "bulma-toast";
import { vi } from "vitest";

import { makeChanges } from "./changesServer";
import operationAnswer from "./fixtures/operationAnswer.json";
import OperationsView from "../views/OperationsView.vue";
import AddPotentialLinkModal from "../components/operations/AddPotentialLinkModal.vue";

// At a limit of the objective the server takes no more links. A link that it has taken must not be sent again, because its
// command would run twice.
vi.mock("bulma-toast", () => ({ toast: vi.fn() }));

const reason = "The step limit of the objective is reached: 2.";
const refusal = { response: { status: 403, data: { error: reason } } };
const noAnswer = Object.assign(new Error("Network Error"), { request: {} });
const operation = { ...operationAnswer, state: "running" };
const other = { ...operation, id: "other", name: "other" };
let $api, wrapper, changes;

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  toast.mockClear();
  const answers = { operations: [operation, other], [`operations/${operation.id}`]: operation, "operations/other": other };
  $api = { get: vi.fn(async (url) => ({ data: structuredClone(answers[url.replace("/api/v2/", "")] ?? []) })), post: vi.fn(async () => ({ data: {} })) };
  changes = makeChanges();
  const post = (url, ...given) => (url === "/api/v2/changes" ? changes.answer(...given) : $api.post(url, ...given));
  const initialState = { operationStore: { operations: { [operation.id]: operation, other }, selectedOperationID: operation.id } };
  wrapper = mount(OperationsView, {
    shallow: true,
    global: { plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false, initialState })], provide: { $api: { ...$api, post } } },
  });
  await flushPromises();
  await openWindow();
});
afterEach(() => {
  wrapper.unmount();
  vi.restoreAllMocks();
});

const openWindow = () => wrapper.findAll("button").find((button) => button.text().includes("Potential Link")).trigger("click");
const sent = () => $api.post.mock.calls.map(([, { paw }]) => paw);
const modal = () => wrapper.findComponent(AddPotentialLinkModal);
async function add(...links) {
  modal().vm.$emit("select", links);
  await flushPromises();
}

test("a refused potential link keeps the window open and says why, until it is opened again", async () => {
  $api.post.mockRejectedValueOnce(refusal);
  await add({ paw: "a" });
  expect(modal().props()).toMatchObject({ active: true, isSending: false, error: `Nothing was added. The server refused this. ${reason}` });
  modal().vm.$emit("close");
  await flushPromises();
  expect(modal().props()).toMatchObject({ active: false, error: "" });
});

test("of several links it says how many were added, and shows them", async () => {
  $api.post.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(refusal);
  await add({ paw: "a" }, { paw: "b" }, { paw: "c" });
  expect(modal().props("error")).toBe(`Only 1 of 3 links were added. The server refused this. ${reason} Another try leaves out what was added.`);
  expect(sent()).toEqual(["a", "b"]);
  changes.tell(operation, [{ ...operation.chain[0], id: "new", host: "host of the new link" }]);
  await flushPromises();
  expect(wrapper.find("#link-table").text()).toContain("host of the new link");
});

test("another try sends only the links that were not added", async () => {
  const links = ["a", "b", "c", "d"].map((paw) => ({ paw }));
  $api.post.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(refusal);
  await add(...links);
  $api.post.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(refusal);
  await add(...links);
  expect(modal().props("error")).toContain("Only 2 of 4 links were added.");
  await add(...links);
  expect(sent()).toEqual(["a", "b", "b", "c", "c", "d"]);
  expect(modal().props()).toMatchObject({ active: false, error: "" });
});

test("of two equal links the second one is still sent", async () => {
  $api.post.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(refusal);
  await add({ paw: "a" }, { paw: "a" });
  await add({ paw: "a" }, { paw: "a" });
  expect(sent()).toEqual(["a", "a", "a"]);
});

test("a link can be added again in a new window", async () => {
  $api.post.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(refusal);
  await add({ paw: "a" }, { paw: "b" });
  modal().vm.$emit("close");
  await flushPromises();
  await openWindow();
  await add({ paw: "a" });
  expect(sent()).toEqual(["a", "b", "a"]);
});

test.each([
  ["no answer", noAnswer, "The server does not answer."],
  ["a fault of the server", { response: { status: 500, data: "" } }, "The server answered with error 500."],
])("after %s it does not claim that nothing was added", async (_, error, reason) => {
  $api.post.mockRejectedValueOnce(error);
  await add({ paw: "a" }, { paw: "b" });
  expect(modal().props("error")).toBe(`It is not known whether a link was added. Look at the list of steps before you try again. ${reason}`);
  $api.post.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(error);
  await add({ paw: "a" }, { paw: "b" });
  expect(modal().props("error")).toBe(`1 of 2 links were added. It is not known whether the next one was added, too. Look at the list of steps before you try again. ${reason} Another try leaves out what was added, and sends the next one again.`);
});

test("after Cancel the other links still go to their own operation, and leave the next window alone", async () => {
  const answers = [];
  $api.post.mockImplementation(() => new Promise((resolve, reject) => { answers.push({ resolve, reject }); }));
  await add({ paw: "a" }, { paw: "b" }, { paw: "c" });
  expect(modal().props("isSending")).toBe(true);
  modal().vm.$emit("close");
  await wrapper.find("select").setValue("other");
  await openWindow();
  // Nothing more is taken while the first links are on their way
  await add({ paw: "x" });
  answers[0].resolve({ data: {} });
  await flushPromises();
  answers[1].reject(refusal);
  await flushPromises();
  expect(sent()).toEqual(["a", "b"]);
  expect($api.post.mock.calls.map(([url]) => url)).toEqual(Array(2).fill(`/api/v2/operations/${operation.id}/potential-links`));
  expect(modal().props()).toMatchObject({ active: true, isSending: false, error: "" });
  expect(toast.mock.calls.at(-1)[0].message.data).toBe(`Only 1 of 3 links were added. The server refused this. ${reason}`);
  // The link that the first operation has is a new one for the other
  $api.post.mockImplementation(async () => ({ data: {} }));
  await add({ paw: "a" });
  expect($api.post).toHaveBeenLastCalledWith("/api/v2/operations/other/potential-links", { paw: "a" });
});

test("links that the server takes close the window", async () => {
  await add({ paw: "a" }, { paw: "b" });
  expect($api.post).toHaveBeenCalledTimes(2);
  expect(modal().props()).toMatchObject({ active: false, error: "" });
});

test("without an answer it is not known whether a link runs again", async () => {
  $api.post.mockRejectedValueOnce(noAnswer);
  await wrapper.findAll("a.icon").at(-1).trigger("click");
  await flushPromises();
  expect(toast.mock.calls.at(-1)[0].message.data).toBe("It is not known whether the link runs again. Look at the list of steps before you try again. The server does not answer.");
});

test("a link that does not run again says why", async () => {
  $api.post.mockRejectedValueOnce(refusal);
  await wrapper.findAll("a.icon").at(-1).trigger("click");
  await flushPromises();
  // As a text node, so that the words of the server are not taken for page code
  expect(toast.mock.calls.at(-1)[0].message.data).toBe(`The link does not run again. The server refused this. ${reason}`);
});
