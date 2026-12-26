import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { vi } from "vitest";
import { nextTick } from "vue";

import ManualCommand from "@/components/operations/ManualCommand.vue";
import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import { useOperationStore } from "@/stores/operationStore";

function open(host_group) {
  const operations = { "op-1": { id: "op-1", state: "running", host_group } };
  const pinia = createTestingPinia({ createSpy: vi.fn, initialState: { operationStore: { operations, selectedOperationID: "op-1" } } });
  const wrapper = mount(ManualCommand, { global: { plugins: [pinia], stubs: { CodeEditor: true } } });
  // As when the page reads the operation again, or when somebody chooses another one
  const setAgents = async (agents) => {
    useOperationStore().operations["op-1"].host_group = agents;
    await nextTick();
  };
  return { wrapper, setAgents, selects: wrapper.findAll("select"), add: wrapper.findAll("button").find((button) => button.text() === "Add Command") };
}

test("an operation without an agent says so and takes no command", async () => {
  const { wrapper, selects, add } = open([]);
  await wrapper.findComponent({ name: "CodeEditor" }).setValue("whoami");
  expect(selects[0].element.selectedOptions[0].text).toBe("This operation has no agent");
  expect(selects[1].findAll("option").length).toBe(0);
  expect(add.element.disabled).toBe(true);
});

test("the first agent and its first executor are chosen", async () => {
  const { wrapper, selects, add } = open([{ paw: "p-1", display_name: "one", executors: ["zsh", "sh"], platform: "darwin" }]);
  await wrapper.findComponent({ name: "CodeEditor" }).setValue("whoami");
  expect(selects.map(({ element }) => element.value)).toEqual(["p-1", "zsh"]);
  expect(add.element.disabled).toBe(false);
});

test("a command waits for another choice when its agent has left", async () => {
  const [one, two] = ["one", "two"].map((name) => ({ paw: `p-${name}`, display_name: name, executors: ["sh"], platform: "linux" }));
  const { wrapper, selects, add, setAgents } = open([one, two]);
  await wrapper.findComponent({ name: "CodeEditor" }).setValue("whoami");
  await setAgents([two]);
  expect(selects[0].element.selectedOptions[0].text).toBe("Choose an agent");
  expect(add.element.disabled).toBe(true);
  await setAgents([]);
  expect(selects[0].element.selectedOptions[0].text).toBe("This operation has no agent");
  expect(add.element.disabled).toBe(true);
  await setAgents([two]);
  await selects[0].setValue("p-two");
  expect(add.element.disabled).toBe(false);
  await add.trigger("click");
  const [, sent] = useOperationStore().addManualCommand.mock.calls[0];
  expect(sent).toMatchObject({ paw: "p-two", agent: two, executor: { name: "sh", command: "whoami", platform: "linux" } });
});

test("a refused command stays in the row, with the reason", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { wrapper, add } = open([{ paw: "p-1", display_name: "one", executors: ["sh"], platform: "linux" }]);
  const { modals } = useCoreDisplayStore();
  modals.operations.showAddManualCommand = true;
  const editor = wrapper.findComponent({ name: "CodeEditor" });
  await editor.setValue("whoami");
  const { addManualCommand } = useOperationStore();
  const reason = "The step limit of the objective is <b>reached</b>: 1.";
  let refuse;
  addManualCommand.mockReturnValueOnce(new Promise((_, reject) => { refuse = reject; }));
  await add.trigger("click");
  // The server gets one command, also after a double click
  expect(add.element.disabled).toBe(true);
  refuse({ response: { status: 403, data: { error: reason } } });
  await flushPromises();
  expect(modals.operations.showAddManualCommand).toBe(true);
  expect(wrapper.find("[role=alert]").text()).toBe(`The command was not added. The server refused this. ${reason}`);
  expect(editor.props("modelValue")).toBe("whoami");
  await add.trigger("click");
  await flushPromises();
  expect(addManualCommand).toHaveBeenCalledTimes(2);
  expect(wrapper.find("[role=alert]").text()).toBe("");
  expect(modals.operations.showAddManualCommand).toBe(false);
});

test("without an answer it is not known whether the command was added", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { wrapper, add } = open([{ paw: "p-1", display_name: "one", executors: ["sh"], platform: "linux" }]);
  await wrapper.findComponent({ name: "CodeEditor" }).setValue("whoami");
  useOperationStore().addManualCommand.mockRejectedValueOnce(Object.assign(new Error("Network Error"), { request: {} }));
  await add.trigger("click");
  await flushPromises();
  expect(wrapper.find("[role=alert]").text()).toBe("It is not known whether the command was added. Look at the list of steps before you try again. The server does not answer.");
});
