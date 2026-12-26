import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { axe, toHaveNoViolations } from "jest-axe";
import { vi } from "vitest";

import recorded from "./fixtures/objectivesRecorded.json";
import ObjectiveSummary from "@/components/objectives/ObjectiveSummary.vue";
import { useObjectiveStore } from "@/stores/objectiveStore";

expect.extend(toHaveNoViolations);

const { limits: server, older } = recorded;
const refusals = { "no-such-objective": server.missing, [server.forbidden[1].error.split(": ")[1]]: server.forbidden };
let get, wrapper;

async function show(props, objectives = server.objectives) {
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false });
  useObjectiveStore().objectives = structuredClone(objectives);
  get = vi.fn(async (url) => {
    const [status, data] = refusals[url.split("/").at(-1)] ?? [500, {}];
    throw { response: { status, data } };
  });
  wrapper = mount(ObjectiveSummary, { props, attachTo: document.body, global: { plugins: [pinia], provide: { $api: { get } } } });
  await flushPromises();
}

// The visible words, line by line
const words = () => wrapper.findAll("p, li").filter((part) => part.text() && !part.classes("is-sr-only")).map((part) => part.text());
const idOf = (name, objectives = server.objectives) => objectives.find((objective) => objective.name === name).id;
const showOne = (name, more = {}) => show({ objectiveId: idOf(name), ...more });

afterEach(() => wrapper.unmount());

describe("the objective of a profile", () => {
  test("shows name, purpose, goals and limits", async () => {
    await showOne("Find the domain controller");
    expect(words()).toEqual([
      "Find the domain controller", "Stop as soon as one is found",
      "Stops as soon as it has found all of these:", "1 remote computer name (remote.host.fqdn)", "At least 3 user names (host.user.name)",
      "Limits: 20 steps, 60 minutes",
    ]);
  });

  test("the default objective runs every step", async () => {
    await showOne("default");
    expect(words()).toEqual(["Run Every Step (Default)"]);
    await wrapper.setProps({ showName: false });
    expect(words()).toEqual([]);
  });

  test("an objective that is not stored yet", async () => {
    const goals = [{ target: "host.user.name", operator: "in", value: "adm", count: 1 }];
    await show({ objective: { name: "New", description: "", goals, limits: { max_minutes: 1 } }, showName: false });
    expect(words()).toEqual(["Stops as soon as it has found:", '1 user name that contains "adm" (host.user.name)', "Limits: 1 minute"]);
    expect(get).not.toHaveBeenCalled();
  });

  test("a profile without an objective gets the default one", async () => {
    await show({ objectiveId: undefined });
    expect(words()[0]).toBe("Run Every Step (Default)");
  });

  test("an objective without goals runs every step, on an older server none", async () => {
    await showOne("No goals");
    expect(words()).toEqual(["No goals"]);
    wrapper.unmount();
    await show({ objectiveId: idOf("No goals", older.objectives) }, older.objectives);
    expect(words()).toEqual(["No goals", "Nothing to find yet, so an operation with this objective runs no step."]);
  });

  test("a goal next to the one of the default objective", async () => {
    const [endless] = server.objectives.find(({ name }) => name === "default").goals;
    const goals = [endless, { target: "file.size", operator: "*", value: "", count: 1, achieved: false }];
    await show({ objectiveId: "o" }, [{ id: "o", name: "Mixed", goals, limits: { max_steps: 1 }, run_every_step: false }]);
    expect(words()).toEqual(["Mixed", "Looks for:", "1 file size (file.size)", "Limits: 1 step", "Goes on after all goals are reached."]);
  });

  test("says why there is nothing to show", async () => {
    const unreadable = server.objectives.find(({ limits }) => limits === "");
    await show({ objectiveId: unreadable.id });
    expect(words().at(-1)).toBe("This objective cannot be read. Operations with it do not start.");
    await wrapper.setProps({ objectiveId: "no-such-objective" });
    await flushPromises();
    expect(words()).toEqual(["This objective does not exist. Operations with this profile do not start."]);
    wrapper.unmount();
    const hidden = idOf("Find the domain controller");
    await show({ objectiveId: hidden }, server.objectives.filter(({ id }) => id !== hidden));
    expect(words()).toEqual(["You cannot see this objective."]);
  });

  test("every missing objective gets its text, with one question to the server", async () => {
    await show({ objectiveId: "no-such-objective" });
    expect(words()).toEqual(["This objective does not exist. Operations with this profile do not start."]);
    await wrapper.setProps({ objectiveId: "another-one" });
    await flushPromises();
    expect(words()).toEqual(["The objective cannot be shown. The server answered with error 500."]);
    expect(get.mock.calls.map(([url]) => url)).toEqual(["/api/v2/objectives/no-such-objective", "/api/v2/objectives/another-one"]);
    // The page loads the list again
    get.mockResolvedValueOnce({ data: structuredClone(server.objectives) });
    await useObjectiveStore().getObjectives({ get });
    await flushPromises();
    expect(words()).toEqual(["The objective cannot be shown. The server answered with error 500."]);
  });

  test("tells which values of the fact source count", async () => {
    await showOne("Find the domain controller", { source: server.source });
    expect(words().at(-1)).toBe("Values in the fact source count too: lab values has 1 user name.");
    wrapper.unmount();
    await showOne("Known already", { source: server.source });
    expect(words().at(-1)).toBe("The fact source already has everything: the operation ends without running a step.");
    // As it was on the server
    expect(server.operations.met_by_source).toMatchObject({ state: "finished", progress: { steps_used: 0 }, objective: { percentage: 100 } });
  });
});

describe("the objective of an operation", () => {
  const strip = (operation) => show({ operation });

  test("shows progress in the strip", async () => {
    await strip(server.operations.goals_running);
    expect(wrapper.find(".head").text()).toMatch(/^Objective: Find the domain controller\s*Steps 3 of 20\s*Minutes 0 of 60$/);
    expect(wrapper.findAll(".goals > li").map((goal) => goal.text().replace(/\s+/g, " "))).toEqual([
      expect.stringMatching(/^Reached ?1 remote computer name \(remote.host.fqdn\): dc01.lab.local$/),
      expect.stringMatching(/^2 of 3 ?At least 3 user names \(host.user.name\): root, admin$/),
    ]);
  });

  test("the default objective: minutes only, the results count the steps", async () => {
    await strip(server.operations.default_running);
    expect(words()).toEqual(["Objective: Run Every Step (Default)", "Minutes 0"]);
  });

  test("says why it ended", async () => {
    const { goals_running, goals_reached, limit_reached, met_by_source } = server.operations;
    const done = "All goals reached, no more steps start.";
    await strip(limit_reached);
    expect(wrapper.text()).toContain("Not Reached, 0 of 1");
    expect(words().at(-1)).toBe("The step limit of the objective is reached: 2.");
    // The server gives no reason when every goal is reached
    for (const operation of [goals_reached, met_by_source, older.operations.goals_reached]) {
      await wrapper.setProps({ operation });
      expect(words().at(-1)).toBe(done);
    }
    // Found by the last steps, after a limit had ended it
    await wrapper.setProps({ operation: { ...goals_reached, stopped_because: limit_reached.stopped_because } });
    expect(words().at(-1)).toBe(limit_reached.stopped_because);
    expect(wrapper.text()).not.toContain(done);
    await wrapper.setProps({ operation: goals_running });
    expect(wrapper.text()).not.toContain(done);
  });

  test("an older server: goals, but no counts", async () => {
    await strip(older.operations.goals_running);
    expect(wrapper.find(".head").text()).toBe("Objective: Find the domain controller");
    expect(wrapper.findAll(".state").map((state) => state.text())).toEqual(["Reached", "Not Reached"]);
  });

  test("many and long values stay short in the strip", async () => {
    const operation = structuredClone(server.operations.goals_running);
    const [fact] = operation.progress.goals[1].facts;
    operation.progress.goals[1].facts = Array.from({ length: 500 }, (_, index) => ({ ...fact, value: `${index}` }));
    await strip(operation);
    expect(wrapper.findAll(".goals > li")[1].text()).toMatch(/: 0, 1, 2 and 497 more$/);
  });

  test("a goal that is reached, and the end, are read out once", async () => {
    const { goals_running, goals_reached, limit_reached } = server.operations;
    const said = () => wrapper.find("[role=status]").text();
    await strip(goals_running);
    expect(said()).toBe("");
    await wrapper.setProps({ operation: goals_reached });
    const news = "Goal reached: at least 3 user names. All goals reached, no more steps start.";
    expect(said()).toBe(news);
    await wrapper.setProps({ operation: structuredClone(goals_reached) });
    expect(said()).toBe(news);
    // Another operation is not news
    await wrapper.setProps({ operation: limit_reached });
    expect(said()).toBe("");
    await wrapper.setProps({ operation: { ...limit_reached, stopped_because: "" } });
    await wrapper.setProps({ operation: limit_reached });
    expect(said()).toBe("The step limit of the objective is reached: 2.");
  });

  test("text from targets stays text", async () => {
    const code = '<img src=x onerror="alert(1)">';
    const operation = JSON.parse(JSON.stringify(server.operations.goals_running), (key, value) => (["value", "host", "name"].includes(key) ? code : value));
    await show({ operation });
    expect(wrapper.text()).toContain(code);
    expect(wrapper.find("img").exists()).toBe(false);
  });
});

test.each([
  ["a profile", { objectiveId: server.operations.goals_running.objective.id, source: server.source }],
  ["the strip", { operation: server.operations.goals_running }],
])("%s has no accessibility violations", async (_, props) => {
  await show(props);
  expect(await axe(wrapper.element)).toHaveNoViolations();
});

// Type: the server tells something and no page shows it. The test takes the fields from the recorded answers and
// changes them one by one; each has to change what is shown somewhere.
describe("every field of an objective and of its progress is shown", () => {
  // The test fails when an entry is no longer needed
  const notShown = {
    "objective.id": "finds the objective in the list",
    "objective.percentage": "the goals are shown one by one",
    "progress.goals[].target": "the goal of the objective has it",
    "progress.goals[].achieved": "the goal of the objective has it",
    "progress.goals[].facts[].trait": "the goal of the objective has it",
    "progress.goals[].facts[].links[]": "the results show which step found a value",
    "progress.goals[].facts[].collected_by[]": "the results show on which computer",
    "progress.goals[].facts[].source": "the page of the fact source shows its values",
  };

  function findPlaces(value, path = []) {
    if (value === null || typeof value !== "object") return [path];
    return Object.entries(value).flatMap(([name, child]) => findPlaces(child, [...path, name]));
  }
  const nameOf = (path) => path.map((part) => (/^\d+$/.test(part) ? "[]" : `.${part}`)).join("").slice(1);

  function change(answer, path) {
    const changed = structuredClone(answer);
    const parent = path.slice(0, -1).reduce((value, name) => value[name], changed);
    const value = parent[path.at(-1)];
    parent[path.at(-1)] = typeof value === "number" ? value + 7 : typeof value === "boolean" ? !value : `${value} changed`;
    return changed;
  }

  async function look(operation) {
    const pages = [];
    const objectives = [{ ...operation.objective }];
    for (const props of [{ operation }, { objectiveId: operation.objective.id }]) {
      await show(props, objectives);
      pages.push(wrapper.text());
      wrapper.unmount();
    }
    return pages.join("\n");
  }

  test("in the strip or with the profile", async () => {
    const answers = Object.values(server.operations).filter(({ objective }) => objective);
    expect(answers.length).toBeGreaterThanOrEqual(4);
    const shown = {};
    for (const answer of answers) {
      const { objective, progress, stopped_because } = answer;
      const before = await look(answer);
      for (const path of findPlaces({ objective, progress, stopped_because })) {
        const name = nameOf(path);
        shown[name] ||= (await look(change(answer, path))) !== before;
      }
    }
    expect(Object.keys(shown).length).toBeGreaterThanOrEqual(18);
    expect(Object.keys(shown).filter((name) => !shown[name]).sort()).toEqual(Object.keys(notShown).sort());
  }, 60000);
});
