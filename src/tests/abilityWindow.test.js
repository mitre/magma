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
// Until the server has taken the changes the window stays open with them.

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
// The second one gives the lists a third system, so that three executors can stay three different ones
const makeAbilities = () => [copy(ability), { ...copy(ability), ability_id: "a-2", name: "Look elsewhere", executors: [executor("darwin", "zsh")] }];

// With `$api` the stores really ask the server
function mountWithAbility(component, { $api, ...options } = {}) {
  const abilities = makeAbilities();
  const initialState = {
    abilityStore: { abilities, payloads: ["linux-1.bin", "other.bin"] },
    adversaryStore: { selectedAdversary: { adversary_id: "p-1", name: "Profile" }, selectedAdversaryRows: readSteps(["a-1"], abilities) },
  };
  config.global.plugins = [createTestingPinia({ createSpy: vi.fn, initialState, stubActions: !$api })];
  return mount(component, { attachTo: document.body, ...($api && { global: { provide: { $api } } }), ...options });
}
const findButton = (wrapper, text) => wrapper.findAll("button").find((button) => button.text() === text);
const findWindow = (wrapper) => wrapper.findAllComponents(CreateEditAbility).find((part) => part.props("active"));

// Everything in the window that can change. A command is read from its coloured text too, because that is what a person sees.
const FIELDS = "input, textarea, select";
const readWindow = (wrapper) => wrapper.findAll(`${FIELDS}, pre, .tag`).map(({ element }) => (
  element.type === "checkbox" ? element.checked : element.matches(FIELDS) ? element.value : element.textContent
));
const valueOf = ({ element }) => (element.type === "checkbox" ? element.checked : element.value);
function chooseValue({ element }) {
  if (element.type === "checkbox") return !element.checked;
  if (element.matches("select")) return element.options[(element.selectedIndex + 1) % element.options.length]?.value ?? element.value;
  return element.type === "number" ? "7" : `${element.value} changed`;
}
async function changeAll(wrapper, isAdding = true) {
  if (isAdding) await findButton(wrapper, "Add Executor").trigger("click");
  const lost = [];
  for (const [index, field] of wrapper.findAll(FIELDS).entries()) {
    if (field.element.disabled || field.element.multiple) continue;
    const value = chooseValue(field);
    await field.setValue(value);
    await flushPromises();
    // The field can be another one by now
    const shown = valueOf(wrapper.findAll(FIELDS)[index]);
    if (shown !== value) lost.push(`field ${index + 1}: shows "${shown}" after "${value}"`);
  }
  expect(lost).toEqual([]);
}

// A new executor has no command yet, and cannot be saved without one. An ability needs its other fields too.
async function addCommands(wrapper) {
  for (const field of wrapper.findAll("textarea, input[type=text], input:not([type], [disabled])")) if (!field.element.value) await field.setValue("x");
  await flushPromises();
}

// Every page part that has this window, and how a person opens it there. The test fails when one is missing.
const places = {
  "../views/AbilitiesView.vue": {
    mount: (options) => mountWithAbility(AbilitiesView, options),
    open: (wrapper) => wrapper.find(".box.ability").trigger("click"),
  },
  "../components/abilities/AbilitySelection.vue": {
    mount: (options) => mountWithAbility(AbilitySelection, { props: { active: true, canCreate: true }, ...options }),
    open: (wrapper) => findButton(wrapper, "Create an Ability").trigger("click"),
  },
  "../components/adversaries/DetailsTable.vue": {
    mount: (options) => mountWithAbility(DetailsTable, options),
    open: async (wrapper) => {
      await wrapper.find("table.is-striped tbody tr").trigger("click");
      await findButton(wrapper, "Edit Ability").trigger("click");
    },
  },
};

afterEach(() => { document.body.innerHTML = ""; });

test("every place with this window is found", () => {
  const sources = import.meta.glob(["../**/*.{vue,js}", "!../plugins/**", "!./**"], { query: "?raw", import: "default", eager: true });
  // The name of the file in any import, also in one that loads it later
  const users = Object.keys(sources).filter((file) => /["'`/]CreateEditAbility(\.vue)?["'`]/.test(sources[file]));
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

  test("stays open with every change and says why when the server does not save it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { saveAbility } = useAbilityStore();
    const failures = [
      [{ response: { status: 400, data: { error: "Too long." } } }, "The ability was not saved. Too long."],
      [{ request: {} }, "It is not known whether the ability was saved. Look at the list of abilities before you try again. The server does not answer."],
    ];
    const findAlert = () => window.find("[role=alert]").text();
    const saveButton = () => window.find("footer .is-primary");
    await addCommands(window);
    const changed = readWindow(window);
    for (const [failure, message] of failures) {
      saveAbility.mockImplementationOnce(async () => { throw Object.assign(new Error("x"), failure); });
      await saveButton().trigger("click");
      await flushPromises();
      expect([findAlert(), readWindow(findWindow(wrapper))]).toEqual([message, changed]);
    }
    await saveButton().trigger("click");
    await flushPromises();
    expect(saveAbility).toHaveBeenCalledTimes(3);
    expect(findWindow(wrapper)).toBeUndefined();
    await place.open(wrapper);
    await flushPromises();
    expect([window.find("[role=alert]").text(), readWindow(findWindow(wrapper))]).toEqual(["", first]);
  });

  test("shows nothing of an earlier try after Reset", async () => {
    await window.find("input:not([disabled], [type])").setValue("");
    await window.find("footer .is-primary").trigger("click");
    expect(window.findAll(".has-text-danger").map((message) => message.text()).join("")).not.toBe("");
    await findButton(window, "Reset").trigger("click");
    expect(window.findAll(".has-text-danger").map((message) => message.text()).join("")).toBe("");
  });

  // Else a change made now is neither sent nor kept
  test("cannot be changed while the server saves it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let refuse;
    useAbilityStore().saveAbility.mockImplementationOnce(() => new Promise((_, reject) => { refuse = () => reject(new Error("x")); }));
    await addCommands(window);
    const findOpen = () => window.findAll(`${FIELDS}, button, a`).filter(({ element }) => !element.matches(":disabled, [inert] *"));
    const before = findOpen().length;
    expect(before).toBeGreaterThan(20);
    await window.find("footer .is-primary").trigger("click");
    expect(findOpen().map((part) => part.text())).toEqual(["Cancel"]);
    refuse();
    await flushPromises();
    expect(findOpen().length).toBe(before);
  });

  // An answer that comes late belongs to the ability that was saved
  test.each([["takes", false], ["refuses", true]])("leaves the window alone that was opened after Save when the server %s the change", async (_, isRefusal) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let answer;
    useAbilityStore().saveAbility.mockImplementationOnce(() => new Promise((resolve, reject) => {
      answer = () => (isRefusal ? reject(new Error("late")) : resolve());
    }));
    await addCommands(window);
    await window.find("footer .is-primary").trigger("click");
    expect([window.find("footer .is-primary").element.disabled, findButton(window, "Reset").element.disabled]).toEqual([true, true]);
    await findButton(window, "Cancel").trigger("click");
    await place.open(wrapper);
    await flushPromises();
    // Nothing is under way in this one
    expect([window.find("footer .is-primary").element.disabled, findButton(window, "Reset").element.disabled]).toEqual([false, false]);
    answer();
    await flushPromises();
    expect(readWindow(findWindow(wrapper))).toEqual(first);
    expect(window.find("[role=alert]").text()).toBe("");
    expect(window.find("footer .is-primary").element.disabled).toBe(false);
  });

  test("stays locked for its own save when an earlier one is answered", async () => {
    const answers = [];
    useAbilityStore().saveAbility.mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
    const locks = [];
    for (let count = 0; count < 2; count += 1) {
      await changeAll(window, count > 0); // the window that is open has a new executor already
      await addCommands(window);
      await window.find("footer .is-primary").trigger("click");
      if (count) break;
      await findButton(window, "Cancel").trigger("click");
      await place.open(wrapper);
      await flushPromises();
    }
    for (const answer of answers) {
      answer();
      await flushPromises();
      locks.push(findWindow(wrapper)?.find("footer .is-primary").element.disabled ?? "closed");
    }
    expect(locks).toEqual([true, "closed"]);
  });
});

// What the server gives back is not always what was sent
test.each(Object.entries(places))("the window in %s closes when the server has saved, and then shows what it saved", async (_, place) => {
  const save = vi.fn(async (url, sent) => ({ data: { ...copy(sent), ability_id: "a-1", name: `${sent.name} (saved)` } }));
  const $api = { get: vi.fn(async (url) => ({ data: url.endsWith("abilities") ? makeAbilities() : [] })), patch: save, post: save };
  const wrapper = place.mount({ $api });
  await flushPromises();
  await place.open(wrapper);
  await flushPromises();
  const window = findWindow(wrapper);
  await changeAll(window);
  await addCommands(window);
  await window.find("footer .is-primary").trigger("click");
  await flushPromises();
  expect(save).toHaveBeenCalledTimes(1);
  expect(findWindow(wrapper)).toBeUndefined();
  await place.open(wrapper);
  await flushPromises();
  const isCreating = findWindow(wrapper).props("creating");
  const { name } = findWindow(wrapper).vm.abilityToEdit;
  expect(name).toBe(isCreating ? undefined : `${save.mock.calls[0][1].name} (saved)`);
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
  }, 60000);
});
