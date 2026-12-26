import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { axe, toHaveNoViolations } from "jest-axe";
import { vi } from "vitest";
import { routeLocationKey, routerKey } from "vue-router";

import recorded from "./fixtures/objectivesRecorded.json";
import ObjectivesView from "../views/ObjectivesView.vue";

expect.extend(toHaveNoViolations);

const { limits: server, older } = recorded;
const find = (name, { objectives } = server) => objectives.find((objective) => objective.name === name);
const domain = find("Find the domain controller");
const profiles = [{ name: "Look around", objective: domain.id }, { name: "Find it", objective: domain.id }, { name: "Old one", objective: "" }];
let $api, router, wrapper;

async function open(query = {}, { objectives } = server, adversaries = profiles, replace = async () => {}) {
  const answers = {
    "/api/v2/objectives": objectives, "/api/v2/adversaries": adversaries, "/api/v2/abilities": server.abilities,
    "/api/v2/sources": [{ ...server.source, facts: [...server.source.facts, { trait: "lab.code", value: "7", score: 1 }] }],
  };
  const store = vi.fn(async (url, data) => ({ data: { id: "new", ...data } }));
  $api = { get: vi.fn(async (url) => ({ data: structuredClone(answers[url]) })), put: store, post: store };
  router = { push: vi.fn(), replace: vi.fn(replace) };
  wrapper = mount(ObjectivesView, {
    attachTo: document.body,
    global: {
      plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })],
      provide: { $api, [routerKey]: router, [routeLocationKey]: { query } },
    },
  });
  await flushPromises();
}

const edit = (name, answers = server) => open({ edit: find(name, answers).id }, answers);
const button = (label) => wrapper.findAll("button").find((b) => (b.attributes("aria-label") ?? b.text()) === label);
const card = (name) => wrapper.findAll("section").find((section) => section.attributes("aria-label") === name);
const form = () => wrapper.find("form");
const field = (label, line = 0) => form().findAll(`[aria-label="${label}"]`)[line];
const limit = (label) => form().findAll("label").find((l) => l.text() === label).find("input");
const stopWhen = (value) => form().find(`input[value=${value}]`).setValue();
const alert = () => form().find("[role=alert]").text();
const sent = () => $api.post.mock.calls.at(-1)?.[1];
const focused = () => document.activeElement;

async function press(label) {
  // Like a click in the browser: it does not send a form with a wrong number
  button(label).element.click();
  await flushPromises();
}

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  vi.restoreAllMocks();
  wrapper.unmount();
});

describe("the page", () => {
  test("objectives read as sentences and name their profiles", async () => {
    await open();
    const [own, everyStep] = [card(domain.name).text(), card("Run Every Step (Default)").text()];
    expect(own).toContain("Stops as soon as it has found all of these:");
    expect(own).toContain("At least 3 user names (host.user.name)");
    expect(own).toContain("Limits: 20 steps, 60 minutes");
    expect(own).toContain("Used by Look around, Find it");
    expect(everyStep).not.toMatch(/exhaustion|1048576|runs forever/);
    // A profile without an objective uses the default one
    expect(everyStep).toContain("Used by Old one");
  });

  test("names only the first of many profiles", async () => {
    await open({}, server, Array.from({ length: 7 }, (_, index) => ({ name: `P${index}`, objective: domain.id })));
    expect(card(domain.name).text()).toContain("Used by P0, P1, P2, P3, P4 and 2 more");
  });

  test("does not call an objective unused while the profiles are still loading", async () => {
    await open();
    wrapper.unmount();
    const { get } = $api;
    let answer;
    $api.get = vi.fn((url) => (url.includes("adversaries") ? new Promise((resolve) => { answer = resolve; }) : get(url)));
    wrapper = mount(ObjectivesView, {
      global: { plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })], provide: { $api, [routerKey]: router, [routeLocationKey]: { query: {} } } },
    });
    await flushPromises();
    expect(wrapper.text()).toContain(domain.name);
    expect(wrapper.text()).not.toContain("Not used");
    answer({ data: [] });
    await flushPromises();
    expect(wrapper.text()).toContain("Not used by a profile that you can see");
  });

  test.each([
    ["the list", {}],
    ["the form for one", { edit: domain.id }],
    ["the form for the default one", { edit: find("default").id }],
    ["the form for a new one", { edit: "new" }],
  ])("%s has no accessibility violations", async (_, query) => {
    await open(query);
    if (query.edit === "new") {
      await stopWhen("found");
      await press("Save");
    }
    expect(await axe(wrapper.element.parentElement, { rules: { region: { enabled: false } } })).toHaveNoViolations();
  });

  test("the adversary page opens the form, once", async () => {
    await open({ edit: domain.id });
    expect(form().find("#objective-name").element.value).toBe(domain.name);
    expect(router.replace).toHaveBeenCalledWith({ query: {} });
    wrapper.unmount();
    await open({ edit: "new" });
    expect(form().find("#objective-name").element.value).toBe("");
    wrapper.unmount();
    // The router scrolls to the top after the address has changed. Later, that would push the form out of sight.
    let change;
    await open({ edit: "new" }, server, profiles, () => new Promise((resolve) => { change = resolve; }));
    expect($api.get).not.toHaveBeenCalled();
    change();
    await flushPromises();
    expect(form().exists()).toBe(true);
    wrapper.unmount();
    // Deleted in the meantime
    await open({ edit: "gone" });
    expect(form().exists()).toBe(false);
    expect(wrapper.find("[role=alert]").text()).toBe("The objective that you wanted to change is not here. It was deleted, or you cannot see it.");
    expect(button("New Objective").element.disabled).toBe(false);
    await press("New Objective");
    expect(wrapper.find("[role=alert]").text()).toBe("");
  });

  describe("without a list of the server", () => {
    const failing = async (list, query) => {
      await open();
      wrapper.unmount();
      const { get } = $api;
      $api.get = vi.fn(async (url) => { if (url.endsWith(list)) throw { response: { status: 500, data: { error: "Broken." } } }; return get(url); });
      wrapper = mount(ObjectivesView, {
        global: { plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })], provide: { $api, [routerKey]: router, [routeLocationKey]: { query } } },
      });
      await flushPromises();
      return wrapper.find("[role=alert]").text();
    };

    test("of profiles it does not call an objective unused", async () => {
      expect(await failing("/adversaries", {})).toBe("The profiles cannot be read. Broken.");
      expect(wrapper.text()).not.toMatch(/Not used|Used by/);
      expect(card(domain.name).text()).toContain("Not known which profiles use it");
    });

    test.each([[{}], [{ edit: domain.id }], [{ edit: "new" }]])("of objectives it says so and opens no form: %j", async (query) => {
      expect(await failing("/objectives", query)).toBe("The objectives cannot be read. Broken.");
      expect(form().exists()).toBe(false);
      expect(button("New Objective").element.disabled).toBe(true);
    });

    test("of abilities the form does not say that none finds a fact", async () => {
      expect(await failing("/abilities", { edit: domain.id })).toBe("The abilities cannot be read. Broken.");
      expect(form().text()).toContain("Not known which abilities find this.");
      expect(form().text()).not.toContain("No ability on this server");
    });
  });

  test("nothing else opens while somebody types", async () => {
    await open({ edit: domain.id });
    const others = [button("New Objective"), ...wrapper.findAll("section button")];
    expect(others.length).toBe(server.objectives.length);
    expect(others.filter(({ element }) => !element.disabled)).toEqual([]);
    await press("Cancel");
    expect(wrapper.findAll("button").filter(({ element }) => element.disabled)).toEqual([]);
  });
});

describe("a new objective", () => {
  beforeEach(async () => {
    await open();
    await press("New Objective");
  });

  test("is stored only on Save, with the fields of the server", async () => {
    expect(focused()).toBe(form().find("#objective-name").element);
    await press("Save");
    expect(alert()).toBe("Give the objective a name.");
    await form().find("#objective-name").setValue("Neighbours");
    expect(alert()).toBe("Choose when the operation should stop.");
    await stopWhen("found");
    await field("What to find").setValue("remote.host.fqdn");
    expect(form().find(".goal").text()).toContain("Found by: Show the computer");
    expect(form().find(".goal code").text()).toBe("remote.host.fqdn");
    await field("How many").setValue(2);
    await field("Condition").setValue("in");
    await field("Value").setValue("lab.");
    await limit("Most minutes").setValue(30);
    expect(form().find(".preview").text()).toMatch(/At least 2 remote computer names that contain "lab." \(remote.host.fqdn\)\s*Limits: 30 minutes/);
    expect($api.post).not.toHaveBeenCalled();
    await press("Save");
    expect($api.post.mock.calls).toEqual([["/api/v2/objectives", {
      name: "Neighbours", description: "", goals: [{ target: "remote.host.fqdn", operator: "in", value: "lab.", count: 2 }], limits: { max_minutes: 30 },
    }]]);
    expect(form().exists()).toBe(false);
    expect(card("Neighbours").text()).toContain('At least 2 remote computer names that contain "lab."');
    expect(wrapper.find("[role=status]").text()).toBe('"Neighbours" was saved.');
    expect(focused()).toBe(button("Edit Neighbours").element);
  });

  test("after every step has run, at most two of them", async () => {
    await form().find("#objective-name").setValue("Two steps");
    await stopWhen("end");
    await limit("Most steps").setValue(2);
    // Nothing to put into words, so no empty box
    expect(form().find(".preview").exists()).toBe(false);
    await press("Save");
    const { achieved, ...everyStep } = find("default").goals[0];
    expect(sent()).toMatchObject({ goals: [everyStep], limits: { max_steps: 2 } });
    expect(card("Two steps").text()).toContain("Limits: 2 steps");
  });

  test("a fact that is not in the list can be typed", async () => {
    await form().find("#objective-name").setValue("Badge");
    await stopWhen("found");
    await field("What to find").setValue("other");
    // It stays a text field also when the name is in the list
    for (const name of ["host.user.name", " lab.badge "]) {
      await field("Fact name").setValue(name);
      expect(field("What to find").element.value).toBe("other");
    }
    expect(form().find(".goal").text()).toContain("No ability on this server finds this by itself.");
    await press("Save");
    expect(sent().goals[0].target).toBe("lab.badge");
  });

  test.each([
    ["a count of zero", () => field("How many"), "0"],
    ["a limit of zero", () => limit("Most minutes"), "0"],
    ["half a step", () => limit("Most steps"), "1.5"],
  ])("does not send %s", async (_, input, value) => {
    await form().find("#objective-name").setValue("Users");
    await stopWhen("found");
    await field("What to find").setValue("host.user.name");
    await input().setValue(value);
    await press("Save");
    expect($api.post).not.toHaveBeenCalled();
    await input().setValue("1");
    await press("Save");
    expect($api.post).toHaveBeenCalledOnce();
  });

  test("Cancel stores nothing and gives the keyboard back", async () => {
    await form().find("#objective-name").setValue("Never mind");
    await stopWhen("end");
    await press("Cancel");
    expect($api.post).not.toHaveBeenCalled();
    expect(focused()).toBe(button("New Objective").element);
  });

  test("the keyboard follows when a line is added or removed", async () => {
    await stopWhen("found");
    await press("Add another");
    expect(focused()).toBe(field("What to find", 1).element);
    await press("Remove line 2");
    expect(focused()).toBe(field("What to find").element);
  });

  test("a double click stores it once", async () => {
    await form().find("#objective-name").setValue("Once");
    await stopWhen("end");
    button("Save").element.click();
    await press("Save");
    expect($api.post).toHaveBeenCalledOnce();
  });
});

describe("an objective that is there", () => {
  test("a refused change keeps the text and says why, Cancel changes nothing", async () => {
    await edit(domain.name);
    await form().find("#objective-name").setValue("Other name");
    await field("How many").setValue(9);
    const [status, data] = server.refused_limits;
    $api.put.mockRejectedValueOnce({ response: { status, data } });
    await press("Save");
    expect(alert()).toBe("Not saved, your text is still here. Must be greater than or equal to 1.");
    expect(form().find("#objective-name").element.value).toBe("Other name");
    await press("Cancel");
    expect(card(domain.name).text()).toContain("1 remote computer name (");
    expect(wrapper.text()).not.toContain("Other name");
    expect(focused()).toBe(button(`Edit ${domain.name}`).element);
  });

  test("the list shows what was saved", async () => {
    await edit(domain.name);
    await form().find("#objective-name").setValue("Other name");
    await field("How many").setValue(9);
    await press("Save");
    expect(card(domain.name)).toBeUndefined();
    expect(card("Other name").text()).toContain("At least 9 remote computer names");
    expect(wrapper.findAll("section").length).toBe(server.objectives.length);
  });

  test("an empty limit is no limit", async () => {
    await edit(domain.name);
    await limit("Most steps").setValue("");
    await press("Save");
    expect(sent().limits).toEqual({ max_minutes: 60 });
  });

  test("limits that cannot be read are asked for again", async () => {
    await edit(server.objectives.find(({ limits }) => limits === "").name);
    expect(form().text()).toContain("The limits could not be read. Enter them again.");
    await limit("Most steps").setValue(5);
    await press("Save");
    expect(sent().limits).toEqual({ max_steps: 5 });
  });

  // An older server finds the default objective by its name. With another name, a restart makes a new one without its limits.
  test("the default one keeps its name and takes limits", async () => {
    await edit("default");
    expect(form().find("#objective-name").exists()).toBe(false);
    expect(form().text()).toContain("default");
    expect(form().find("input[value=end]").element.checked).toBe(true);
    await limit("Most steps").setValue(7);
    await press("Save");
    expect(sent()).toEqual({ ...find("default"), limits: { max_steps: 7 } });
    expect(card("Run Every Step (Default)").text()).toContain("Limits: 7 steps");
  });

  test("the default one is still the default one with another name", async () => {
    const renamed = server.objectives.map((objective) => (objective.name === "default" ? { ...objective, name: "Everything" } : objective));
    await open({ edit: find("default").id }, { objectives: renamed });
    expect(form().find("#objective-name").exists()).toBe(false);
    await limit("Most steps").setValue(7);
    await press("Save");
    expect(sent()).toEqual({ ...find("default"), name: "Everything", limits: { max_steps: 7 } });
    // The profile without an objective of its own
    expect(card("Everything").text()).toContain("Used by Old one");
  });

  test("something to find replaces the goal of the default one", async () => {
    await edit("default");
    await stopWhen("found");
    await field("What to find").setValue("host.user.name");
    // The stored one says itself that it runs every step. That is no longer true for what is typed.
    expect(form().find(".preview").text()).toMatch(/^Stops as soon as it has found:\s*1 user name \(host.user.name\)$/);
    await press("Save");
    expect(sent().goals).toEqual([{ target: "host.user.name", operator: "*", value: "", count: 1 }]);
  });

  test("an older server is not asked for limits, and an objective without goals needs a choice", async () => {
    await edit("No goals", older);
    expect(form().text()).not.toContain("Limits");
    await press("Save");
    expect(alert()).toBe("Choose when the operation should stop.");
    await stopWhen("end");
    await press("Save");
    expect(sent()).not.toHaveProperty("limits");
  });

  test("one that goes on after its goals says so, and can lose that", async () => {
    const [endless] = find("default").goals;
    const mixed = { ...domain, name: "Mixed", goals: [...domain.goals, endless], run_every_step: false };
    await open({ edit: mixed.id }, { objectives: [mixed] });
    expect(form().text()).toContain("Go on after everything is found");
    expect(form().text()).not.toContain("exhaustion");
    await press("Save");
    expect(sent()).toEqual(mixed);
    await press("Edit Mixed");
    await press("Remove line 3");
    await press("Save");
    expect(sent().goals).toEqual(domain.goals);
  });
});

// Type: opening something and saving it unchanged changes it on the server
describe("the form gives back what it got", () => {
  const all = [...server.objectives, ...older.objectives].map((objective) => [objective.name, objective]);

  test.each(all)("%s, saved without a change", async (_, objective) => {
    await open({ edit: objective.id }, "limits" in objective ? server : older);
    // An older server runs nothing without a goal, so the form asks first, see above
    if (!("limits" in objective) && !objective.goals.length) return;
    await press("Save");
    // An empty text stands for limits that the server cannot read. It does not take the text back.
    expect(sent()).toEqual(objective.limits === "" ? { ...objective, limits: {} } : objective);
  });

  test("there are enough of them, and every field of the form changes what is sent", async () => {
    expect(all.length).toBeGreaterThanOrEqual(10);
    await edit(domain.name);
    const count = form().findAll("input, select, textarea").length;
    expect(count).toBeGreaterThanOrEqual(12);
    for (let index = 0; index < count; index += 1) {
      wrapper.unmount();
      await edit(domain.name);
      const input = form().findAll("input, select, textarea")[index];
      // The chosen answer is the one that is there
      if (input.element.type === "radio" && input.element.checked) continue;
      const other = () => [...input.element.options].find(({ value, selected, disabled }) => !selected && !disabled && value !== "other").value;
      await input.setValue(input.element.type === "radio" ? undefined : input.element.tagName === "SELECT" ? other() : input.element.type === "number" ? "7" : "changed");
      // Another condition needs a value
      if (field("Value")) await field("Value").setValue("5");
      await press("Save");
      expect(sent(), `field ${index + 1}`).toBeDefined();
      expect(sent(), `field ${index + 1}`).not.toEqual(domain);
    }
  }, 60000);
});
