import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { toast } from "bulma-toast";
import { vi } from "vitest";
import AddPotentialLinkModal from "../components/operations/AddPotentialLinkModal.vue";

vi.mock("bulma-toast", () => ({ toast: vi.fn() }));
beforeEach(() => toast.mockClear());

const agents = ["first", "second"].map((paw) => ({ paw, display_name: paw, platform: "linux", executors: [`${paw}-sh`] }));
const ability = { ability_id: "list", name: "List files", executors: [{ name: "first-sh", platform: "linux", command: "ls" }] };

async function show(agentsOfServer, props, abilities = [ability]) {
  const answers = { "/api/v2/agents": agentsOfServer, "/api/v2/abilities": abilities };
  const $api = { get: vi.fn(async (url) => ({ data: answers[url] ?? [] })) };
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false });
  const wrapper = mount(AddPotentialLinkModal, { props: { active: true, ...props }, global: { plugins: [pinia], provide: { $api } } });
  await flushPromises();
  return { $api, wrapper, executor: wrapper.findAll("select").find((select) => select.text().includes("Select an executor")).element.value };
}

test("starts with the agent it is opened for", async () => {
  expect((await show(agents, { agent: agents[1] })).executor).toBe("second-sh");
});

test("starts with the first agent when it is opened for none", async () => {
  expect((await show(agents)).executor).toBe("first-sh");
});

test("starts with the agent that was seen last when it is opened for none", async () => {
  const seen = agents.map((agent, index) => ({ ...agent, last_seen: `2026-0${index + 1}-01T00:00:00Z` }));
  expect((await show(seen)).executor).toBe("second-sh");
});

test("starts with an executor of its agent when it is opened again for another one", async () => {
  const { wrapper } = await show(agents, { agent: agents[0] });
  await wrapper.setProps({ active: false });
  await wrapper.setProps({ active: true, agent: agents[1] });
  await flushPromises();
  expect(wrapper.findAll("select").find((select) => select.text().includes("Select an executor")).element.value).toBe("second-sh");
});

test("opens when the server has no agent", async () => {
  const { $api, executor } = await show([]);
  expect(executor).toBe("");
  expect($api.get).toHaveBeenCalledWith("/api/v2/abilities");
});

test("a potential link gets the chosen agent and its executor", async () => {
  const { wrapper } = await show(agents);
  await wrapper.find(".ability").trigger("click");
  await wrapper.find("button.is-primary").trigger("click");
  const [[[link]]] = wrapper.emitted("select");
  expect(link).toMatchObject({ paw: "first", executor: { name: "first-sh", platform: "linux", command: "ls" } });
});

// The server makes the command from the code. It takes an empty one for "none", and one that somebody has typed as it is.
test.each([["", ""], ["./built.exe -v", "./built.exe -v"]])("an ability with code instead of a command is sent with the command %j", async (typed, command) => {
  const code = { code: "package main", language: "go", build_target: "built.exe" };
  const { wrapper } = await show(agents, {}, [{ ...ability, executors: [{ ...ability.executors[0], ...code, command: null }] }]);
  await wrapper.find(".ability").trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("Link Command");
  if (typed) await wrapper.find("textarea").setValue(typed);
  await wrapper.find("button.is-primary").trigger("click");
  const [[[link]]] = wrapper.emitted("select");
  expect(link).toMatchObject({ paw: "first", executor: { name: "first-sh", platform: "linux", ...code, command } });
});

test.each([
  ["agent", []],
  ["executor", [{ ...agents[0], executors: [] }]],
])("without an %s the list stays open and says what is missing", async (_, agentsOfServer) => {
  const { wrapper } = await show(agentsOfServer);
  await wrapper.find(".ability").trigger("click");
  expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ message: "Select an agent and an executor first." }));
  expect(wrapper.find(".ability").exists()).toBe(true);
});

test("nothing is added before a potential link is chosen", async () => {
  const { wrapper } = await show(agents);
  await wrapper.find("button.is-primary").trigger("click");
  expect(wrapper.emitted("select")).toBeUndefined();
});

test("nothing more is added while the links are being sent", async () => {
  const { wrapper } = await show(agents);
  await wrapper.find(".ability").trigger("click");
  const button = wrapper.find("button.is-primary");
  await wrapper.setProps({ isSending: true });
  await button.trigger("click");
  expect([button.element.disabled, wrapper.emitted("select")]).toEqual([true, undefined]);
  await wrapper.setProps({ isSending: false });
  await button.trigger("click");
  expect(wrapper.emitted("select")).toHaveLength(1);
});

test("a window that is opened again starts at the list", async () => {
  const { wrapper } = await show(agents);
  await wrapper.setProps({ active: true });
  await wrapper.find(".ability").trigger("click");
  await wrapper.setProps({ active: false });
  await wrapper.setProps({ active: true });
  const button = wrapper.find("button.is-primary");
  await button.trigger("click");
  expect([wrapper.findAll(".ability").length > 0, button.element.disabled, wrapper.emitted("select")]).toEqual([true, true, undefined]);
});
