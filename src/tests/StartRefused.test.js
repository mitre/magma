import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { vi } from "vitest";
import CreateModal from "../components/operations/CreateModal.vue";
import { CHANGES } from "./changesServer";
import CreateScheduleModal from "../components/schedules/CreateScheduleModal.vue";
import operationAnswer from "./fixtures/operationAnswer.json";
import OperationsView from "../views/OperationsView.vue";
import { useCoreDisplayStore } from "../stores/coreDisplayStore";
import { useScheduleStore } from "../stores/schedulesStore";

// The server does not start every profile with every planner
const reason = 'The planner "<b>guided</b>" does not support steps with their own values.';
const refusal = { response: { status: 400, data: { error: reason } } };
const answers = {
  "/api/v2/sources": [{ id: "s-1", name: "basic" }],
  "/api/v2/planners": [{ id: "pl-1", name: "guided" }],
};

let $api, wrapper, modals;

async function mountWithStores(component, modal) {
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false });
  $api = {
    get: vi.fn(async (url) => ({ data: answers[url] ?? [] })),
    post: vi.fn(async (url, data) => ({ status: 200, data: { ...data, id: "new" } })),
    put: vi.fn(async (url, data) => ({ status: 200, data })),
  };
  modals = useCoreDisplayStore().modals[modal];
  wrapper = mount(component, { props: { selectInterval: vi.fn() }, global: { plugins: [pinia], provide: { $api } } });
  await flushPromises();
  modals.showCreate = true;
  await flushPromises();
}

async function press(text) {
  await wrapper.findAll("button").find((button) => button.text() === text).trigger("click");
  await flushPromises();
}

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  vi.restoreAllMocks();
  wrapper.unmount();
  document.querySelectorAll(".notification .delete").forEach((button) => button.click());
});

test("a refused operation keeps the window open and says why", async () => {
  await mountWithStores(CreateModal, "operations");
  $api.post.mockRejectedValueOnce(refusal);
  await wrapper.find("input").setValue("Look around");
  await press("Start");
  expect(modals.showCreate).toBe(true);
  expect(wrapper.find("[role=alert]").text()).toBe(`The operation was not created. ${reason}`);
  expect(document.body.textContent).not.toContain("Look around created");

  await press("Start");
  expect($api.post).toHaveBeenCalledTimes(2);
  expect(modals.showCreate).toBe(false);
  expect(wrapper.find("[role=alert]").text()).toBe("");
  expect(document.body.textContent).toContain("Look around created");
});

test.each(["created", "updated"])("a schedule that is not %s keeps the window open and says why", async (change) => {
  await mountWithStores(CreateScheduleModal, "schedules");
  if (change === "updated") {
    const task = { name: "Look", adversary: {}, source: { id: "s-1" }, planner: { id: "pl-1" }, jitter: "2/8", group: "" };
    useScheduleStore().$patch({ schedules: { old: { id: "old", schedule: "0 0 1 1 *", task } }, selectedScheduleID: "old" });
    modals.showCreate = false;
    await flushPromises();
    modals.showCreate = true;
    await flushPromises();
  } else {
    const fields = wrapper.findAll("input");
    await fields[0].setValue("0 0 1 1 *");
    await fields[1].setValue("Look");
  }
  $api.post.mockRejectedValueOnce(refusal);
  $api.put.mockRejectedValueOnce(refusal);
  await wrapper.findAll("footer button").at(-1).trigger("click");
  await flushPromises();
  expect($api.post.mock.calls.length + $api.put.mock.calls.length).toBe(1);
  expect(modals.showCreate).toBe(true);
  expect(document.body.textContent).toContain(`The schedule was not ${change}. ${reason}`);
});

// Its profile may have been deleted since the first run
test.each([
  ["a refusal", refusal, `The operation was not started again. ${reason}`],
  ["no answer", Object.assign(new Error("Network Error"), { request: {} }),
    "It is not known whether the operation was started again. Look at the list of operations before you try again. The server does not answer."],
])("an operation that does not run again after %s says why", async (_, error, text) => {
  const operation = { ...operationAnswer, state: "finished" };
  $api = { get: vi.fn(async (url) => ({ data: url.endsWith("/operations") ? [structuredClone(operation)] : [] })), post: vi.fn().mockRejectedValue(error) };
  const initialState = { operationStore: { operations: { [operation.id]: operation }, selectedOperationID: operation.id } };
  const plugins = [createTestingPinia({ createSpy: vi.fn, stubActions: false, initialState })];
  wrapper = mount(OperationsView, { shallow: true, global: { plugins, provide: { $api } } });
  await flushPromises();
  await wrapper.findAll("a.icon").find((button) => button.html().includes("fa-redo")).trigger("click");
  await flushPromises();
  // The page also asks what is new
  expect($api.post.mock.calls.filter(([url]) => url !== CHANGES)).toHaveLength(1);
  expect(document.body.textContent).toContain(text);
});

describe.each([
  ["operation", CreateModal, "operations", (sent) => sent],
  ["schedule", CreateScheduleModal, "schedules", (sent) => sent.task],
])("the run state of a new %s", (_, component, modal, readOperation) => {
  test.each([
    ["Pause on start", "paused"],
    ["Run immediately", "running"],
  ])("%s sends %s", async (choice, state) => {
    await mountWithStores(component, modal);
    if (modal === "schedules") await wrapper.find("input").setValue("0 0 1 1 *");
    await wrapper.findAll("input")[modal === "schedules" ? 1 : 0].setValue("Look");
    const label = wrapper.findAll("label").find((label) => label.text() === choice);
    await wrapper.find(`#${label.attributes("for")}`).trigger("click");
    await wrapper.findAll("footer button").at(-1).trigger("click");
    await flushPromises();
    expect($api.post).toHaveBeenCalledTimes(1);
    expect(readOperation($api.post.mock.calls[0][1]).state).toBe(state);
  });
});
