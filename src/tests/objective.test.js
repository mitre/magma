import recorded from "./fixtures/objectivesRecorded.json";
import { CONDITIONS, countInSource, DEFAULT_ID, describeGoal, findDefault, isDefault, objectiveName, readObjective, readSource } from "@/utils/objective";

const goal = (fields) => ({ target: "host.user.name", operator: "*", value: "", count: 1, achieved: false, ...fields });
const operation = (fields) => ({ id: "op", state: "running", ...fields });

describe("the conditions of a goal", () => {
  test.each([
    [{}, "1 user name"],
    [{ count: 3 }, "at least 3 user names"],
    [{ count: 0 }, "0 user names"],
    [{ operator: "==", value: "admin" }, '1 user name that is "admin"'],
    [{ operator: "==", value: "admin", count: 2 }, 'at least 2 user names that are "admin"'],
    [{ operator: "in", value: "adm" }, '1 user name that contains "adm"'],
    [{ operator: "in", value: "adm", count: 2 }, 'at least 2 user names that contain "adm"'],
    [{ target: "host.print.size", operator: ">", value: "100", count: 2 }, 'at least 2 sizes of a printed file that are above "100"'],
    [{ operator: "=>", value: "9" }, '1 user name that is "9"'],
    [{ target: "" }, "1 fact with no name"],
  ])("%j is: %s", (fields, text) => {
    expect(describeGoal(goal(fields))).toBe(text);
  });

  test("the words after 0 are those after 2", () => {
    CONDITIONS.forEach(({ operator }) => {
      const [none, two] = [0, 2].map((count) => describeGoal(goal({ operator, value: "5", count })));
      expect(none).toBe(two.replace("at least 2 ", "0 "));
    });
  });

  // Type: two things that core tells apart look the same on the page
  test("the form offers those of core, each with its own words and its own sentences", () => {
    expect(CONDITIONS.length).toBeGreaterThanOrEqual(7);
    expect(CONDITIONS.map(({ operator }) => operator).sort()).toEqual([...recorded.conditions.operators].sort());
    expect(new Set(CONDITIONS.map(({ words }) => words)).size).toBe(CONDITIONS.length);
    [1, 2].forEach((count) => {
      const sentences = CONDITIONS.map(({ operator }) => describeGoal(goal({ operator, value: "5", count })));
      expect(new Set(sentences).size).toBe(CONDITIONS.length);
    });
  });

  test("a value meets a goal when core says so", () => {
    const { cases } = recorded.conditions;
    expect(cases.length).toBeGreaterThan(500);
    const differences = cases.filter(([operator, value, found, met]) => {
      const source = { facts: [{ trait: "host.user.name", value: found, score: 1 }] };
      return Boolean(countInSource(goal({ operator, value }), source)) !== met;
    });
    expect(differences).toEqual([]);
  });
});

describe("the values of a fact source", () => {
  const { source, operations, objectives } = recorded.limits;

  test("count only with a score above 0", () => {
    expect(source.facts.map(({ score }) => score)).toEqual([1, 0]);
    expect(countInSource(goal(), source)).toBe(1);
    // Core counts the same
    expect(operations.met_by_source.progress.goals[0].facts.map(({ value }) => value)).toEqual(["root"]);
  });

  test("meet every goal, except when the operation goes on after its goals", () => {
    const read = (goals) => readSource(readObjective({ goals, run_every_step: false }), source);
    const endless = objectives.find(isDefault).goals[0];
    expect(read([goal()])).toEqual({ texts: ["1 user name"], meetsAll: true });
    expect(read([endless, goal()])).toEqual({ texts: ["1 user name"], meetsAll: false });
    expect(read([goal({ count: 2 })])).toEqual({ texts: ["1 user name"], meetsAll: false });
    expect(read([])).toEqual({ texts: [], meetsAll: false });
  });
});

test("only the server's own objective is called the default one", () => {
  expect(recorded.limits.objectives.filter(isDefault).map(objectiveName)).toEqual(["Run Every Step (Default)"]);
  expect(recorded.older.objectives.filter(isDefault).map(objectiveName)).toEqual(["Run Every Step (Default)"]);
  // With something to find, it does not run every step any more
  expect(objectiveName({ name: "default", goals: [goal()] })).toBe("default");
});

// Type: a new name for something makes the pages lose it. A copy has another id and gets no role of the first one.
describe("the default objective of the server", () => {
  test("is found in what each server sends", () => {
    [recorded.limits, recorded.older].forEach(({ objectives }) => expect(findDefault(objectives).id).toBe(DEFAULT_ID));
  });

  test("keeps its role with another name, also beside one that takes the old name", () => {
    const { objectives } = recorded.limits;
    const renamed = objectives.map((objective) => ({ ...objective, name: "renamed" }));
    expect(findDefault(renamed).id).toBe(DEFAULT_ID);
    expect(findDefault([{ id: "other", name: "default" }, ...renamed]).id).toBe(DEFAULT_ID);
    expect(objectiveName(findDefault(renamed))).toBe("renamed");
  });

  test("is found by its name on a server that has it with another id", () => {
    expect(findDefault([{ id: "a", name: "own" }, { id: "b", name: "default" }]).id).toBe("b");
    expect(findDefault([{ id: "a", name: "own" }])).toBe(undefined);
  });
});

describe("how far an operation is", () => {
  const { limits, older } = recorded;

  test("a running and a finished one", () => {
    const { goals_running, goals_reached, limit_reached } = limits.operations;
    const running = readObjective(goals_running.objective, goals_running);
    expect(running.goals.map(({ state, isReached }) => [state, isReached])).toEqual([["Reached", true], ["2 of 3", false]]);
    expect(running.goals[1].values).toEqual(["root", "admin"]);
    expect(running).toMatchObject({ limits: { steps: 20, minutes: 60 }, used: { steps: goals_running.progress.steps_used, minutes: 0 }, isReached: false });
    const reached = readObjective(goals_reached.objective, goals_reached);
    expect(reached.goals.map(({ state }) => state)).toEqual(["Reached", "Reached"]);
    expect(reached.isReached).toBe(true);
    ["finished", "out_of_time"].forEach((state) => {
      expect(readObjective(limit_reached.objective, { ...limit_reached, state }).goals[0].state).toBe("Not Reached, 0 of 1");
    });
  });

  test("a server without progress", () => {
    const { goals_running } = older.operations;
    const { goals, used, canBeRead } = readObjective(goals_running.objective, goals_running);
    expect(goals.map(({ state, values }) => [state, values])).toEqual([["Reached", []], ["Not Reached", []]]);
    expect([used, canBeRead]).toEqual([null, true]);
  });

  test("a server that stops checking at the first open goal", () => {
    const { goals } = readObjective({ goals: [goal(), goal({ target: "file.size" })] }, operation());
    expect(goals.map(({ state }) => state)).toEqual(["Not Reached", "Not Known"]);
  });

  test("a server that only counts", () => {
    expect(readObjective({ goals: [goal({ found: 1, count: 2 })] }, operation()).goals[0].state).toBe("1 of 2");
  });

  test("an equal value from two places is listed once", () => {
    const fact = { trait: "host.user.name", value: "admin", links: [] };
    const facts = [{ ...fact, source: "s-1", collected_by: [] }, { ...fact, source: "op", collected_by: ["p-1", "gone"] }];
    const progress = { steps_used: 1, minutes_used: 0, goals: [{ target: "host.user.name", achieved: false, facts }] };
    const { goals } = readObjective({ goals: [goal({ count: 3 })] }, operation({ progress }));
    expect(goals[0]).toMatchObject({ state: "2 of 3", values: ["admin"] });
  });
});
