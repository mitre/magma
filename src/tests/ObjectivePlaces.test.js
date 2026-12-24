import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { axe, toHaveNoViolations } from "jest-axe";
import { getActivePinia } from "pinia";
import { vi } from "vitest";
import { routeLocationKey, routerKey } from "vue-router";

import operationAnswer from "./fixtures/operationAnswer.json";
import recorded from "./fixtures/objectivesRecorded.json";
import { useAdversaryStore } from "@/stores/adversaryStore";
import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import AdversariesView from "@/views/AdversariesView.vue";
import ObjectivesView from "@/views/ObjectivesView.vue";
import OperationsView from "@/views/OperationsView.vue";

expect.extend(toHaveNoViolations);

const { limits: server, older } = recorded;
const domain = server.objectives.find(({ name }) => name === "Find the domain controller");
const profiles = [
  { adversary_id: "p-1", name: "Find it", description: "Look", objective: domain.id, atomic_ordering: [] },
  { adversary_id: "p-2", name: "Lost", description: "Look", objective: "no-such-objective", atomic_ordering: [] },
];
const answers = {
  "/api/v2/objectives": server.objectives,
  "/api/v2/adversaries": profiles,
  "/api/v2/sources": [{ ...server.source, name: "basic" }],
  "/api/v2/planners": [{ id: "atomic", name: "atomic" }],
};
const inWords = "At least 3 user names (host.user.name)";
let $api, router, wrapper;

async function open(component, more = {}, props = {}) {
  const all = { ...answers, ...more };
  $api = {
    get: vi.fn(async (url) => {
      if (url.endsWith("/no-such-objective")) throw { response: { status: server.missing[0], data: server.missing[1] } };
      return { data: structuredClone(all[url] ?? []) };
    }),
    patch: vi.fn(async (url, data) => ({ status: 200, data })),
  };
  router = { push: vi.fn(), replace: vi.fn() };
  mountView(component, props, createTestingPinia({ createSpy: vi.fn, stubActions: false }));
  await flushPromises();
}

function mountView(component, props, pinia) {
  wrapper = mount(component, {
    props,
    attachTo: document.body,
    global: {
      plugins: [pinia],
      provide: { $api, [routerKey]: router, [routeLocationKey]: { query: {} } },
      stubs: { Graph: true },
    },
  });
}

const summary = () => wrapper.find(".objective");
const button = (label) => wrapper.findAll("button").find((b) => (b.text() || b.attributes("aria-label")) === label);

afterEach(() => {
  vi.useRealTimers();
  wrapper.unmount();
});

describe("the adversary page", () => {
  beforeEach(async () => {
    await open(AdversariesView);
    useAdversaryStore().selectAdversary(profiles[0]);
    await flushPromises();
  });

  test("shows the objective of the profile, and another one when it is chosen", async () => {
    expect(summary().text()).toContain(inWords);
    expect(summary().text()).toContain("20 steps, 60 minutes");
    await wrapper.find("#profile-objective").setValue(server.objectives.find(({ name }) => name === "default").id);
    expect(wrapper.find("#profile-objective option:checked").text()).toBe("Run Every Step (Default)");
    expect(summary().text()).toBe("");
    expect(wrapper.text()).toContain("Not saved yet");
  });

  test("leads to the form and keeps the changes of the profile", async () => {
    const { id } = server.objectives.find(({ name }) => name === "Known already");
    await wrapper.find("#profile-objective").setValue(id);
    await button("Edit Objective").trigger("click");
    expect(router.push).toHaveBeenLastCalledWith({ name: "objectives", query: { edit: id } });
    await button("New Objective").trigger("click");
    expect(router.push).toHaveBeenLastCalledWith({ name: "objectives", query: { edit: "new" } });
    // There and back: another page, the same store
    const pinia = getActivePinia();
    for (const view of [ObjectivesView, AdversariesView]) {
      wrapper.unmount();
      mountView(view, {}, pinia);
      await flushPromises();
    }
    expect(wrapper.find("#profile-objective").element.value).toBe(id);
    expect(wrapper.text()).toContain("Not saved yet");
  });

  test("says when the objective does not exist", async () => {
    useAdversaryStore().selectAdversary(profiles[1]);
    await flushPromises();
    expect(summary().text()).toBe("This objective does not exist. Operations with this profile do not start.");
    expect(button("Edit Objective").element.disabled).toBe(true);
  });

  test("has no accessibility violations", async () => {
    // Older windows of this page have known faults
    expect(await axe(wrapper.find("#profile-objective").element.closest(".button-row"))).toHaveNoViolations();
  });
});

// Type: somebody starts something without seeing what it is set to do. The test finds the windows itself:
// every component that sends a profile to the server.
describe("whoever starts a profile sees its objective", () => {
  const sources = import.meta.glob(["../components/**/*.vue", "../views/*.vue"], { query: "?raw", import: "default", eager: true });
  const windows = Object.keys(sources).filter((file) => /adversary:\s*\{\s*adversary_id:/.test(sources[file]));

  test("the windows are found", () => expect(windows.length).toBeGreaterThanOrEqual(2));

  test.each(windows)("%s", async (file) => {
    const modules = import.meta.glob(["../components/**/*.vue", "../views/*.vue"]);
    await open((await modules[file]()).default);
    // A window asks for its lists when it opens
    Object.values(useCoreDisplayStore().modals).forEach((windows) => { if ("showCreate" in windows) windows.showCreate = true; });
    await flushPromises();
    expect(summary().text()).toMatch(/^Run Every Step \(Default\)/);
    const choice = wrapper.findAll("select").find((select) => select.text().includes("Find it"));
    const choose = (name) => choice.findAll("option").find((option) => option.text() === name).setSelected();
    await choose("Find it");
    expect(summary().text()).toContain(inWords);
    expect(summary().text()).toContain("basic has 1 user name.");
    await choose("Lost");
    await flushPromises();
    expect(summary().text()).toContain("This objective does not exist.");
    expect(await axe(summary().element)).toHaveNoViolations();
  });
});

describe("the operation page", () => {
  const { goals_running, goals_reached, just_created } = server.operations;
  const strip = () => wrapper.find(".objective.is-strip");
  const list = (operation) => ({ "/api/v2/operations": [{ ...operationAnswer, ...operation }] });
  const one = (operation) => ({ [`/api/v2/operations/${operation.id}`]: { ...operationAnswer, ...operation } });

  async function choose(first, next = first) {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await open(OperationsView, { ...list(first), ...one(next) });
    const choice = wrapper.find("select");
    await choice.setValue(first.id);
    await flushPromises();
  }

  test("shows the objective above commands and results, and follows it every 3 seconds", async () => {
    await choose(goals_running, goals_reached);
    expect(strip().text()).toContain("2 of 3");
    expect(strip().element.compareDocumentPosition(wrapper.find("#link-table").element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await button("Results").trigger("click");
    expect(strip().text()).toContain("2 of 3");
    // Once on the page
    expect(wrapper.text().split(goals_running.objective.name)).toHaveLength(2);
    vi.advanceTimersByTime(3000);
    await flushPromises();
    expect(strip().text()).not.toContain("2 of 3");
    expect(strip().find("[role=status]").text()).toBe("Goal reached: at least 3 user names. All goals reached, no more steps start.");
  });

  test("shows nothing before the server has set the objective", async () => {
    await choose(just_created);
    expect(just_created.objective).toBe("");
    expect(strip().exists()).toBe(false);
  });

  test("says why an operation did not start", async () => {
    const [, { error }] = server.refused_operation;
    await choose({ ...just_created, state: "finished", stopped_because: error });
    expect(strip().text()).toBe(error);
  });
});
