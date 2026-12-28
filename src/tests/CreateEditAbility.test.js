import { mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { vi } from "vitest";

import CreateEditAbility from "@/components/abilities/CreateEditAbility.vue";

// "Add Executor" starts with a system that the abilities of the server have a command for
test.each([
  ["macOS, if it can", [["linux", "sh"], ["darwin", "zsh"]], ["darwin", "zsh"]],
  ["another system, if no ability is for macOS", [["windows", "psh"], ["linux", "sh"]], ["windows", "psh"]],
  ["an empty choice, if there is no ability", [], ["", ""]],
])("a new executor starts with %s", async (_, commands, expected) => {
  const abilities = commands.map(([platform, name], index) => ({
    ability_id: `${index}`, name: "Look", tactic: "discovery", technique_id: "T1", technique_name: "Look", executors: [{ platform, name }],
  }));
  const pinia = createTestingPinia({ createSpy: vi.fn, initialState: { abilityStore: { abilities } } });
  const ability = { name: "x", tactic: "", technique_id: "", technique_name: "", executors: [] };
  const wrapper = mount(CreateEditAbility, { props: { ability, active: false, creating: true }, global: { plugins: [pinia] } });
  await wrapper.setProps({ ability: { ...ability }, active: true });
  await wrapper.findAll("button").find((button) => button.text() === "Add Executor").trigger("click");
  const { platform, name } = wrapper.vm.abilityToEdit.executors[0];
  expect([platform, name]).toEqual(expected);
});

// Singleton, Repeatable, Delete payload: what Caldera saves for an ability that does not say it
test("the boxes of a new ability start as Caldera would save them", async () => {
  const findTicks = (wrapper) => wrapper.findAll("input[type=checkbox]").map(({ element }) => element.checked);
  const wrapper = mount(CreateEditAbility, { props: { ability: {}, active: false, creating: true } });
  expect(findTicks(wrapper)).toEqual([false, false, true]);
  await wrapper.setProps({ ability: { delete_payload: false, singleton: true } });
  expect(findTicks(wrapper)).toEqual([true, false, false]);
  await wrapper.setProps({ ability: {} });
  expect(findTicks(wrapper)).toEqual([false, false, true]);
});

// A plugin of the server can make the command from code. The form does not show the code, so it leaves it as it is.
test.each([
  ["a command", { command: "ls" }, true],
  ["code and its language", { command: null, code: "package main", language: "go" }, true],
  ["code without a language", { command: null, code: "package main", language: null }, false],
  ["no command and no code", { command: null, code: null, language: "go" }, false],
])("an ability with %s can be saved: %s", async (_, values, isSaved) => {
  const executor = { platform: "linux", name: "sh", timeout: 60, cleanup: [], parsers: [], payloads: [], ...values };
  const ability = { ability_id: "a", name: "Look", tactic: "discovery", technique_id: "T1", technique_name: "Look", executors: [executor] };
  const $api = { get: vi.fn(async () => ({ data: [] })), patch: vi.fn(async (url, data) => ({ data })) };
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false });
  const wrapper = mount(CreateEditAbility, { props: { ability: {}, active: false, creating: false }, global: { plugins: [pinia], provide: { $api } } });
  await wrapper.setProps({ ability, active: true });
  await wrapper.findAll("button").find((button) => button.text() === "Save").trigger("click");
  expect($api.patch.mock.calls.map(([, { executors }]) => executors)).toEqual(isSaved ? [[executor]] : []);
  expect(wrapper.text().includes("Each executor must have a command")).toBe(!isSaved);
});

// The server keeps one command for each platform and executor: of two alike only the last one would come back
test.each([
  ["the same platform and executor twice", ["sh", "sh"], ["linux", "linux"], "There are two executors for sh on Linux."],
  ["two executors of one platform", ["sh", "bash"], ["linux", "linux"], ""],
  ["one executor on two platforms", ["sh", "sh"], ["linux", "darwin"], ""],
])("an ability with %s says so and is not sent, or is saved whole", async (_, names, platforms, said) => {
  const executors = names.map((name, index) => ({ platform: platforms[index], name, command: `echo ${index}`, timeout: 60, cleanup: [], parsers: [], payloads: [] }));
  const ability = { ability_id: "a", name: "Look", tactic: "discovery", technique_id: "T1", technique_name: "Look", executors };
  const $api = { get: vi.fn(async () => ({ data: [] })), patch: vi.fn(async (url, data) => ({ data })) };
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false });
  const wrapper = mount(CreateEditAbility, { props: { ability: {}, active: false, creating: false }, global: { plugins: [pinia], provide: { $api } } });
  await wrapper.setProps({ ability, active: true });
  await wrapper.findAll("button").find((button) => button.text() === "Save").trigger("click");
  expect($api.patch.mock.calls.map(([, data]) => data.executors)).toEqual(said ? [] : [executors]);
  expect(wrapper.text().includes(said || "There are two executors")).toBe(Boolean(said));
});
