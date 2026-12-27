import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { axe, toHaveNoViolations } from "jest-axe";
import { vi } from "vitest";
import DetailsTable from "../components/adversaries/DetailsTable.vue";
import ImportModal from "../components/adversaries/ImportModal.vue";
import { useAbilityStore } from "../stores/abilityStore";
import { useAdversaryStore } from "../stores/adversaryStore";
import { useCoreDisplayStore } from "../stores/coreDisplayStore";

expect.extend(toHaveNoViolations);

const executor = (platform, command) => ({ platform, name: "sh", command, cleanup: [], parsers: [], payloads: [] });
const ability = (ability_id, name, executors) => ({
  ability_id, name, executors, tactic: "discovery", technique_id: "T1", technique_name: "Technique", requirements: [],
});
const abilities = [
  ability("folder", "List a folder", [executor("linux", "ls #{dir.path}"), executor("windows", "dir #{dir.path}")]),
  ability("user", "<b>Who</b> am I", [executor("linux", "whoami")]),
];
const folderStep = {
  ability_id: "folder",
  metadata: {
    step_id: "a",
    executor_facts: {
      linux: [{ trait: "dir.path", value: "/etc" }],
      windows: [{ trait: "dir.path", value: "C:\\Users" }],
    },
  },
};
const profile = {
  adversary_id: "p-1",
  name: "Look around",
  description: "First look",
  objective: "o-1",
  tags: ["lab"],
  plugin: "stockpile",
  atomic_ordering: ["user", folderStep, "gone"],
};

let $api, serverProfiles, store, wrapper;

async function mountWithStores(component) {
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false });
  serverProfiles = [profile];
  $api = {
    get: vi.fn(async (url) => ({ data: { "/api/v2/abilities": abilities, "/api/v2/adversaries": serverProfiles }[url] ?? [] })),
    post: vi.fn(async (url, data) => ({ status: 200, data: { adversary_id: "new", ...data } })),
    patch: vi.fn(async (url, data) => ({ status: 200, data: { ...profile, ...data } })),
  };
  useAbilityStore().abilities = abilities;
  store = useAdversaryStore();
  store.adversaries = [profile];
  store.selectAdversary(profile);
  // The test router and the icons come from setup.js
  wrapper = mount(component, { attachTo: document.body, global: { plugins: [pinia], provide: { $api } } });
  await flushPromises();
}

const button = (label, parent = wrapper) =>
  parent.findAll("button").find((b) => b.attributes("aria-label") === label || b.text() === label);
const form = () => wrapper.find("[aria-labelledby=step-form-title] form");
const field = (label) => wrapper.find(`input[aria-label="${label}"]`);
const stepRows = () => wrapper.findAll("table.is-striped tbody tr");
const names = () => stepRows().map((row) => row.find(".step-name").text());
const sentSteps = () => $api.patch.mock.calls.at(-1)[1].atomic_ordering;

afterEach(() => wrapper.unmount());

describe("the steps of a profile", () => {
  beforeEach(() => mountWithStores(DetailsTable));

  test("are all shown, with their values, and are not page code", () => {
    expect(names()).toEqual(["<b>Who</b> am I", "List a folder", "Undefined Ability"]);
    expect(stepRows()[1].text()).toContain("/etc");
    expect(stepRows()[1].text()).toContain("C:\\Users");
    expect(stepRows()[2].text()).toContain("gone is not on this server");
  });

  test("have no accessibility violations, with and without the step form", async () => {
    const options = { rules: { region: { enabled: false } } };
    expect(await axe(wrapper.find("table.is-striped").element, options)).toHaveNoViolations();
    await stepRows()[1].trigger("click");
    expect(await axe(form().element.parentElement, options)).toHaveNoViolations();
  });

  test("are saved as they came, with the fields of the page only", async () => {
    await button("Save").trigger("click");
    const { name, description, objective, atomic_ordering } = profile;
    expect($api.patch.mock.calls).toEqual([["/api/v2/adversaries/p-1", { name, description, objective, atomic_ordering }]]);
  });

  test("a value typed for Linux does not touch Windows, and Cancel drops it", async () => {
    await stepRows()[1].trigger("click");
    await field("dir.path on Linux, use 1").setValue("/tmp");
    await button("Cancel", form()).trigger("click");
    expect(store.hasUnsavedChanges).toBe(false);

    await stepRows()[1].trigger("click");
    expect(field("dir.path on Linux, use 1").element.value).toBe("/etc");
    await field("dir.path on Linux, use 1").setValue("/srv");
    await form().trigger("submit");
    expect(wrapper.text()).toContain("Not saved yet");
    await button("Save").trigger("click");
    expect(sentSteps()[1].metadata.executor_facts).toEqual({
      linux: [{ trait: "dir.path", value: "/srv" }],
      windows: [{ trait: "dir.path", value: "C:\\Users" }],
    });
    await flushPromises();
    expect(wrapper.text()).not.toContain("Not saved yet");
  });

  test("a saved change does not move the systems, and every window lists them in the same order", async () => {
    // The server gives the commands and the values of an ability in any order
    useAbilityStore().abilities = [{ ...abilities[0], executors: [...abilities[0].executors].reverse() }];
    await flushPromises();
    const order = (element) => element.text().match(/Linux|Windows/g);
    expect(order(stepRows()[1].find(".step"))).toEqual(["Linux", "Windows"]);
    await stepRows()[1].trigger("click");
    expect(order(form().find("thead"))).toEqual(["Linux", "Windows"]);
    await field("dir.path on Linux, use 1").setValue("/srv");
    await form().trigger("submit");
    await button("Save").trigger("click");
    await flushPromises();
    expect(Object.keys(sentSteps()[1].metadata.executor_facts)).toEqual(["windows", "linux"]);
    store.selectAdversary(store.adversaries[0]);
    await flushPromises();
    expect(stepRows()[1].text()).toContain("/srv");
    expect(order(stepRows()[1].find(".step"))).toEqual(["Linux", "Windows"]);
    expect(order(wrapper.find("[aria-labelledby=fact-breakdown-title] table"))).toEqual(["Linux", "Windows"]);
  });

  test("the form says on which system a use is skipped", async () => {
    await stepRows()[1].trigger("click");
    await button("Add another use").trigger("click");
    await flushPromises();
    expect(document.activeElement).toBe(field("dir.path on Linux, use 2").element);
    await field("dir.path on Linux, use 2").setValue("/srv");
    expect(form().text()).toContain("this step is skipped on Windows");
    await form().trigger("submit");
    await stepRows()[1].trigger("click");
    await flushPromises();
    expect(document.activeElement).toBe(wrapper.find("#step-form-title").element);
    await button("Remove use 1").trigger("click");
    await form().trigger("submit");
    expect(stepRows()[1].text()).toContain("Skipped on Windows");
    expect(names()).toHaveLength(3);
  });

  test("are copied, moved with the arrow keys and removed", async () => {
    await button("Copy step 2, List a folder").trigger("click");
    expect(names()).toEqual(["<b>Who</b> am I", "List a folder", "List a folder", "Undefined Ability"]);
    const handle = () => stepRows()[0].find("[role=button]");
    await handle().trigger("keydown", { key: "ArrowUp" });
    await handle().trigger("keydown", { key: "ArrowDown" });
    await flushPromises();
    expect(names()[1]).toBe("<b>Who</b> am I");
    expect(document.activeElement).toBe(stepRows()[1].find("[role=button]").element);
    await button("Remove step 1, List a folder").trigger("click");
    await button("Save").trigger("click");
    expect(sentSteps()).toEqual(["user", { ...folderStep, metadata: { ...folderStep.metadata, step_id: expect.any(String) } }, "gone"]);
    expect(sentSteps()[1].metadata.step_id).not.toBe("a");
  });

  test("follow a change of the ability", async () => {
    const abilityStore = useAbilityStore();
    abilityStore.abilities = [{ ...abilities[0], name: "New name" }];
    await flushPromises();
    expect(names()).toEqual(["Undefined Ability", "New name", "Undefined Ability"]);
    expect(store.hasUnsavedChanges).toBe(false);
  });

  test.each([
    [{ response: { status: 403, data: { error: "Not yours" } } }, "The server refused this. Not yours"],
    [{ response: { status: 404, data: { error: "Adversary not found" } } }, "Adversary not found"],
    [{ response: { status: 422, data: { json: { atomic_ordering: { 1: ["Unknown <b>system</b>"] } } } } }, "Step 2: Unknown <b>system</b>"],
    [{ response: { status: 500, data: "500 Internal Server Error" } }, "The server answered with error 500."],
    [{ request: {} }, "The server does not answer."],
  ])("a failed save sends nothing twice, says why and keeps the input: %j", async (error, message) => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    $api.patch.mockRejectedValueOnce(error);
    await button("Remove step 1, <b>Who</b> am I").trigger("click");
    await button("Save").trigger("click");
    await flushPromises();
    expect($api.patch).toHaveBeenCalledTimes(1);
    expect($api.post).not.toHaveBeenCalled();
    expect(wrapper.find(".notification").text()).toContain(message);
    expect(names()).toHaveLength(2);
    expect(store.hasUnsavedChanges).toBe(true);
    expect(store.adversaries[0].atomic_ordering).toHaveLength(3);

    await button("Save").trigger("click");
    await flushPromises();
    expect(wrapper.find(".notification").exists()).toBe(false);
    expect(store.hasUnsavedChanges).toBe(false);
  });

  test("a save that fails after another profile was opened does not promise the changes", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    let fail;
    $api.patch.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    await button("Remove step 1, <b>Who</b> am I").trigger("click");
    await button("Save").trigger("click");
    store.adversaries.push({ ...profile, adversary_id: "p-2", name: "Other" });
    store.selectAdversary(store.adversaries[1]);
    fail({ request: {} });
    await flushPromises();
    expect(wrapper.find(".notification").text()).toBe('"Look around" was not saved. The server does not answer.');
    expect(store.hasUnsavedChanges).toBe(false);
    // They are there when it is opened again
    store.selectAdversary(store.adversaries[0]);
    await flushPromises();
    expect(names()).toEqual(["List a folder", "Undefined Ability"]);
    expect(wrapper.text()).toContain("Not saved yet");
  });

  test("a save that is answered with another code than 200 is not a save", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    $api.patch.mockResolvedValueOnce({ status: 202, data: { ...profile, name: "Not this" } });
    await button("Remove step 1, <b>Who</b> am I").trigger("click");
    await button("Save").trigger("click");
    await flushPromises();
    expect(wrapper.find(".notification").text()).toContain("202");
    expect(wrapper.text()).toContain("Not saved yet");
    expect(names()).toEqual(["List a folder", "Undefined Ability"]);
    expect(store.adversaries[0].name).toBe("Look around");
  });

  // From now on the answer waits for the returned function. Without data the server refuses
  function holdAnswer() {
    let give;
    $api.patch.mockImplementationOnce((url, data) => new Promise((resolve, reject) => {
      give = async (isMade = true) => {
        if (isMade) resolve({ status: 200, data: { ...profile, ...data } });
        else reject({ request: {} });
        await flushPromises();
      };
    }));
    return (isMade) => give(isMade);
  }

  test.each([["before the answer", true], ["after the answer", false]])("what is changed during a save is there again when another profile was opened %s", async (_, isEarly) => {
    store.adversaries.push({ ...profile, adversary_id: "p-2", name: "Other" });
    const giveAnswer = holdAnswer();
    await button("Remove step 1, <b>Who</b> am I").trigger("click");
    await button("Save").trigger("click");
    await button("Edit name and description").trigger("click");
    await field("Adversary name").setValue("Typed");
    await stepRows()[0].trigger("click");
    await field("dir.path on Linux, use 1").setValue("/typed");
    await form().trigger("submit");
    if (!isEarly) await giveAnswer();
    expect(wrapper.text()).toContain("Not saved yet");
    store.selectAdversary(store.adversaries[1]);
    await flushPromises();
    expect(names()).toHaveLength(3);
    expect(wrapper.text()).not.toContain("Not saved yet");
    if (isEarly) await giveAnswer();
    // The ability gets another name in the meantime
    useAbilityStore().abilities = [{ ...abilities[0], name: "New name" }];
    await flushPromises();
    store.selectAdversary(store.adversaries[0]);
    await flushPromises();
    expect(names()).toEqual(["New name", "Undefined Ability"]);
    expect(stepRows()[0].text()).toContain("/typed");
    expect(wrapper.text()).toContain("Not saved yet");
    await button("Save").trigger("click");
    await flushPromises();
    expect($api.patch.mock.lastCall[1].name).toBe("Typed");
    expect(JSON.stringify(sentSteps())).toContain("/typed");
    expect(wrapper.text()).not.toContain("Not saved yet");
  });

  // Somebody saves without a change. While the answer is on its way, the list brings what somebody else has saved
  test("after a save that is refused the page shows what the server has, but not while a step is in the form", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const save = async () => {
      const giveAnswer = holdAnswer();
      await button("Save").trigger("click");
      return giveAnswer;
    };
    let giveAnswer = await save();
    store.adversaries = [{ ...profile, name: "Theirs" }];
    await flushPromises();
    expect(store.selectedAdversary.name).toBe("Look around");
    await giveAnswer(false);
    expect(store.selectedAdversary.name).toBe("Theirs");

    giveAnswer = await save();
    await stepRows()[1].trigger("click");
    await field("dir.path on Linux, use 1").setValue("/typed");
    store.adversaries = [{ ...profile, name: "Theirs again", atomic_ordering: ["user"] }];
    await flushPromises();
    await giveAnswer(false);
    await form().trigger("submit");
    expect(stepRows()[1].text()).toContain("/typed");
    expect(store.hasUnsavedChanges).toBe(true);
  });

  // Otherwise the focus would be lost
  test("the rows of a profile stay when it was saved and when the list is read again", async () => {
    await button("Remove step 1, <b>Who</b> am I").trigger("click");
    const row = stepRows()[0].element;
    const ids = store.selectedAdversaryRows.map(({ row_id }) => row_id);
    await button("Save").trigger("click");
    await flushPromises();
    store.adversaries = JSON.parse(JSON.stringify(store.adversaries));
    await flushPromises();
    expect(store.selectedAdversaryRows.map(({ row_id }) => row_id)).toEqual(ids);
    expect(stepRows()[0].element).toBe(row);
  });

  test("a saved change leaves the step in the form", async () => {
    const giveAnswer = holdAnswer();
    await button("Remove step 1, <b>Who</b> am I").trigger("click");
    await button("Save").trigger("click");
    await stepRows()[0].trigger("click");
    await field("dir.path on Linux, use 1").setValue("/typed");
    await giveAnswer();
    await form().trigger("submit");
    expect(stepRows()[0].text()).toContain("/typed");
    expect(store.hasUnsavedChanges).toBe(true);
  });

  test("the typed values stay when the ability is edited from the form", async () => {
    await stepRows()[1].trigger("click");
    await field("dir.path on Linux, use 1").setValue("/srv");
    await button("Edit Ability", form()).trigger("click");
    expect(form().exists()).toBe(false);
    expect(stepRows()[1].text()).toContain("/srv");
    expect(store.hasUnsavedChanges).toBe(true);
  });

  test("are taken from another profile as it is now, with ids of their own", async () => {
    const window = () => wrapper.find("[aria-labelledby=add-from-adversary-title]");
    const choose = async () => {
      await button("Add Adversary").trigger("click");
      await flushPromises();
      expect(window().find("select").element.value).toBe("");
      await window().find("select").setValue("p-1");
    };
    await choose();
    expect(window().text()).toContain("/etc");
    await button("Close", window()).trigger("click");
    const changed = { ...folderStep, metadata: { step_id: "a", executor_facts: { linux: [{ trait: "dir.path", value: "/new" }] } } };
    serverProfiles = [{ ...profile, atomic_ordering: [changed] }];
    await choose();
    expect(window().text()).not.toContain("/etc");
    await button("Select 1 Abilities", window()).trigger("click");
    await button("Save").trigger("click");
    // The profile on the page, in which nobody had changed anything, is the one of now as well
    expect(sentSteps()).toHaveLength(2);
    expect(sentSteps()[1].metadata.executor_facts).toEqual(changed.metadata.executor_facts);
    expect(sentSteps()[1].metadata.step_id).not.toBe("a");
  });

  test("an empty name is refused", async () => {
    store.selectedAdversary.name = " ";
    await button("Save").trigger("click");
    expect($api.patch).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("can't be blank");
  });
});

describe("importing a profile", () => {
  async function choose(text) {
    const input = wrapper.find("input[type=file]");
    Object.defineProperty(input.element, "files", { value: [new File([text], "a.yml")], configurable: true });
    await input.trigger("change");
    await vi.waitFor(() => expect(wrapper.find("[role=status]").text() + wrapper.find("[role=alert]").text()).not.toBe(""));
  }

  beforeEach(async () => {
    await mountWithStores(ImportModal);
    useCoreDisplayStore().modals.adversaries.showImport = true;
  });

  test("a broken file is not sent", async () => {
    await choose("name: x");
    expect(wrapper.find("[role=alert]").text()).toContain("no list of steps");
    expect(button("Import").element.disabled).toBe(true);
  });

  test("a profile that the server already has becomes a copy, a double click makes one", async () => {
    await choose("id: p-1\nname: Look\natomic_ordering:\n- user\n");
    button("Import as a copy").trigger("click");
    button("Import as a copy").trigger("click");
    await flushPromises();
    expect($api.post.mock.calls).toEqual([["/api/v2/adversaries", { name: "Look (copy)", atomic_ordering: ["user"] }]]);
    expect(store.selectedAdversary.name).toBe("Look (copy)");
  });

  test("a refused import keeps the window open and says why", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    $api.post.mockRejectedValueOnce({ response: { status: 422, data: { error: "Unknown system" } } });
    await choose("id: p-2\nname: Look\natomic_ordering:\n- user\n");
    await button("Import").trigger("click");
    await flushPromises();
    expect(wrapper.find("[role=alert]").text()).toContain("Unknown system");
    expect(useCoreDisplayStore().modals.adversaries.showImport).toBe(true);
    expect($api.post).toHaveBeenCalledTimes(1);
  });
});
