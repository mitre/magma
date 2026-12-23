import { config, flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { vi } from "vitest";

import CreateEditAbility from "@/components/abilities/CreateEditAbility.vue";
import AbilitySelection from "@/components/abilities/AbilitySelection.vue";
import DetailsTable from "@/components/adversaries/DetailsTable.vue";
import AbilitiesView from "@/views/AbilitiesView.vue";
import { useAbilityStore } from "@/stores/abilityStore";
import { readSteps } from "@/utils/profileSteps";

// The window of an ability shows what "Save" sends: after "Reset", after a row was removed, and when it is opened again.

const executor = (platform, name) => ({
  platform, name, command: `run on ${platform}`, timeout: 60, cleanup: [1, 2].map((number) => `clean ${number} on ${platform}`),
  payloads: [`${platform}-1.bin`, `${platform}-2.bin`],
  parsers: [1, 2].map((number) => ({ module: `parser ${number} on ${platform}`, parserconfigs: [{ source: `source ${number}`, edge: "", target: "" }] })),
});
const ability = {
  ability_id: "a-1", name: "Look", description: "Looks around", tactic: "discovery", technique_id: "T1", technique_name: "Technique",
  singleton: false, repeatable: true, delete_payload: true,
  executors: [executor("linux", "sh"), executor("windows", "psh")],
  requirements: [1, 2].map((number) => ({ module: `requirement ${number}`, relationship_match: [{ source: `fact ${number}`, edge: "", target: "" }] })),
};
const copy = (value) => JSON.parse(JSON.stringify(value));

function mountWithAbility(component, options) {
  const abilities = [copy(ability)];
  const initialState = {
    abilityStore: { abilities, payloads: ["linux-1.bin", "other.bin"] },
    adversaryStore: { selectedAdversary: { adversary_id: "p-1", name: "Profile" }, selectedAdversaryRows: readSteps(["a-1"], abilities) },
  };
  config.global.plugins = [createTestingPinia({ createSpy: vi.fn, initialState })];
  return mount(component, { attachTo: document.body, ...options });
}
const findButton = (wrapper, text) => wrapper.findAll("button").find((button) => button.text() === text);
const findWindow = (wrapper) => wrapper.findAllComponents(CreateEditAbility).find((part) => part.props("active"));

// Everything in the window that can change. A command is read from its coloured text too, because that is what a person sees.
const FIELDS = "input, textarea, select";
const readWindow = (wrapper) => wrapper.findAll(`${FIELDS}, pre, .tag`).map(({ element }) => (
  element.type === "checkbox" ? element.checked : element.matches(FIELDS) ? element.value : element.textContent
));
async function changeAll(wrapper) {
  await findButton(wrapper, "Add Executor").trigger("click");
  for (const field of wrapper.findAll(FIELDS)) {
    const { element } = field;
    if (element.disabled || element.multiple) continue;
    if (element.type === "checkbox") await field.setValue(!element.checked);
    else if (element.matches("select")) await field.setValue([...element.options].find(({ selected }) => !selected)?.value ?? element.value);
    else await field.setValue(element.type === "number" ? "7" : `${element.value} changed`);
  }
  await flushPromises();
}

// Every page part that has this window, and how a person opens it there. The test fails when one is missing.
const places = {
  "../views/AbilitiesView.vue": {
    mount: () => mountWithAbility(AbilitiesView),
    open: (wrapper) => wrapper.find(".box.ability").trigger("click"),
  },
  "../components/abilities/AbilitySelection.vue": {
    mount: () => mountWithAbility(AbilitySelection, { props: { active: true, canCreate: true } }),
    open: (wrapper) => findButton(wrapper, "Create an Ability").trigger("click"),
  },
  "../components/adversaries/DetailsTable.vue": {
    mount: () => mountWithAbility(DetailsTable),
    open: async (wrapper) => {
      await wrapper.find("table.is-striped tbody tr").trigger("click");
      await findButton(wrapper, "Edit Ability").trigger("click");
    },
  },
};

afterEach(() => { document.body.innerHTML = ""; });

test("every place with this window is found", () => {
  const sources = import.meta.glob(["../components/**/*.vue", "../views/*.vue"], { query: "?raw", import: "default", eager: true });
  const users = Object.keys(sources).filter((file) => /import \w+ from ".*\/CreateEditAbility\.vue"/.test(sources[file]));
  expect(users.sort()).toEqual(Object.keys(places).sort());
});

describe.each(Object.entries(places))("the window in %s", (_, place) => {
  let wrapper, window, first;
  beforeEach(async () => {
    wrapper = place.mount();
    await flushPromises();
    await place.open(wrapper);
    await flushPromises();
    window = findWindow(wrapper);
    first = readWindow(window);
    expect(first.length).toBeGreaterThan(5);
    await changeAll(window);
    expect(readWindow(window)).not.toEqual(first);
  });

  test("shows after Reset what it showed at first", async () => {
    await findButton(window, "Reset").trigger("click");
    await flushPromises();
    expect(readWindow(window)).toEqual(first);
  });

  test.each([
    ["Cancel", () => findButton(window, "Cancel")],
    ["a click beside it", () => window.find(".modal-background")],
  ])("shows nothing of what was thrown away with %s", async (_, findCloser) => {
    await findCloser().trigger("click");
    expect(findWindow(wrapper)).toBeUndefined();
    await place.open(wrapper);
    await flushPromises();
    expect(readWindow(findWindow(wrapper))).toEqual(first);
  });
});

describe("the window of an ability", () => {
  async function openWindow(saved) {
    const wrapper = mountWithAbility(CreateEditAbility, { props: { ability: {}, active: false, creating: false } });
    await wrapper.setProps({ ability: copy(saved), active: true });
    await flushPromises();
    return wrapper;
  }
  // What "Save" sends
  async function save(wrapper) {
    const { saveAbility } = useAbilityStore();
    await findButton(wrapper, "Save").trigger("click");
    expect(saveAbility).toHaveBeenCalledTimes(1);
    return copy(saveAbility.mock.calls[0][1]);
  }
  // A window that is opened anew shows what it gets, so it tells what the other one has to show
  async function readNewWindow(saved) {
    const wrapper = await openWindow(saved);
    const shown = readWindow(wrapper);
    wrapper.unmount();
    return shown;
  }

  test("sends what it shows after a change of every field", async () => {
    const wrapper = await openWindow(ability);
    await changeAll(wrapper);
    const shown = readWindow(wrapper);
    expect(shown).toEqual(await readNewWindow(await save(wrapper)));
  });

  // A button with a cross takes a row away: an executor, a cleanup command, a requirement, a parser or a payload
  test("shows the rows that stay after any row was removed", async () => {
    const findCrosses = (wrapper) => wrapper.findAll("button, a").filter((button) => button.classes("is-delete") || button.find("[icon='fas fa-times']").exists());
    const wrapper = await openWindow(ability);
    const count = findCrosses(wrapper).length;
    wrapper.unmount();
    // Two of each kind, and the requirements are shown with both executors
    expect(count).toBe(18);
    const wrong = [];
    for (let index = 0; index < count; index += 1) {
      const wrapper = await openWindow(ability);
      const cross = findCrosses(wrapper)[index];
      const kind = cross.element.closest(".field:has(> .label), .box").querySelector(".label").textContent;
      const name = cross.classes("delete-btn") ? "Executor" : kind;
      await cross.trigger("click");
      await flushPromises();
      const shown = readWindow(wrapper);
      const sent = await save(wrapper);
      expect(sent).not.toEqual(ability);
      const expected = await readNewWindow(sent);
      const different = expected.filter((value, place) => value !== shown[place]);
      if (different.length || shown.length !== expected.length) wrong.push(`${name}, cross ${index + 1}: does not show ${different.join(", ")}`);
      wrapper.unmount();
    }
    expect(wrong).toEqual([]);
  });
});
