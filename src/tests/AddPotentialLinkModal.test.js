import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { toast } from "bulma-toast";
import AddPotentialLinkModal from "../components/operations/AddPotentialLinkModal.vue";

jest.mock("bulma-toast", () => ({ toast: jest.fn() }));
// The editor imports CSS, which Jest does not load; the window only needs a placeholder.
jest.mock("../components/core/CodeEditor.vue", () => ({
  name: "CodeEditor",
  render: () => null,
}));

const ability = {
  ability_id: "a1",
  name: "Find user",
  tactic: "discovery",
  technique_id: "T1033",
  technique_name: "System Owner/User Discovery",
  description: "whoami",
  executors: [{ name: "sh", platform: "linux", command: "whoami" }],
};

const agent = (paw, lastSeen) => ({
  paw,
  display_name: `host-${paw}`,
  platform: "linux",
  executors: ["sh"],
  last_seen: lastSeen,
});

function apiReturning({
  agents = [],
  abilities = [ability],
  sources = [],
} = {}) {
  const data = {
    "/api/v2/agents": agents,
    "/api/v2/abilities": abilities,
    "/api/v2/sources": sources,
  };
  return {
    get: jest.fn((url) =>
      url in data
        ? Promise.resolve({ data: data[url] })
        : Promise.resolve({ data: { found: [] } })
    ),
  };
}

async function mountModal(api, props = {}) {
  setActivePinia(createPinia());
  const wrapper = mount(AddPotentialLinkModal, {
    props: { active: true, operation: { source: { facts: [] } }, ...props },
    global: {
      provide: { $api: api },
      stubs: { CodeEditor: true, "font-awesome-icon": true },
      directives: { tooltip: {} },
    },
  });
  await flushPromises();
  return wrapper;
}

beforeEach(() => toast.mockClear());

test("with no agents the window still loads abilities and sources", async () => {
  const api = apiReturning({ sources: [{ id: "s1", name: "basic" }] });
  const wrapper = await mountModal(api);

  const urls = api.get.mock.calls.map(([url]) => url);
  expect(urls).toEqual(
    expect.arrayContaining(["/api/v2/abilities", "/api/v2/sources"])
  );
  expect(wrapper.findAll(".ability")).toHaveLength(1);
  expect(wrapper.text()).toContain("1 available links");
});

test("clicking an ability with no agent asks to select one first", async () => {
  const wrapper = await mountModal(apiReturning());

  await wrapper.find(".ability").trigger("click");
  await flushPromises();

  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({
      message:
        "Select an agent and an executor that can run this ability first.",
    })
  );
  // Still on the list, not on an empty link form.
  expect(wrapper.text()).toContain("Select a potential link");
});

test("with agents and none passed in, the most recently seen agent is picked", async () => {
  const agents = [
    agent("older", "2026-01-01T00:00:00Z"),
    agent("newest", "2026-06-01T00:00:00Z"),
  ];
  const wrapper = await mountModal(apiReturning({ agents }));

  expect(wrapper.vm.filters.agent.paw).toBe("newest");
  expect(wrapper.vm.filters.executor).toBe("sh");

  await wrapper.find(".ability").trigger("click");
  await flushPromises();
  expect(toast).not.toHaveBeenCalled();
  expect(wrapper.text()).toContain("Find user");
  expect(wrapper.vm.potentialLinkCommand).toBe("whoami");
});

test("an agent passed in is kept", async () => {
  const agents = [agent("other", "2026-06-01T00:00:00Z")];
  const passed = agent("passed", "2026-01-01T00:00:00Z");
  const wrapper = await mountModal(apiReturning({ agents }), { agent: passed });

  expect(wrapper.vm.filters.agent.paw).toBe("passed");
  expect(wrapper.vm.filters.executor).toBe("sh");
  expect(wrapper.text()).toContain("host-passed - passed");
});
