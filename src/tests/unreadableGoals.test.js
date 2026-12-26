import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { vi } from "vitest";

import operationAnswer from "./fixtures/operationAnswer.json";
import recorded from "./fixtures/objectivesRecorded.json";
import { explore, fileOf, prepare, views } from "./explore";
import ObjectiveForm from "@/components/objectives/ObjectiveForm.vue";
import ObjectiveSummary from "@/components/objectives/ObjectiveSummary.vue";
import { countFacts } from "@/utils/factNames";
import { countUnreadable, isReadable, readObjective, readSource } from "@/utils/objective";

// The server stores any text in a goal, and a file can hold anything. One goal that a page cannot read hides neither the
// other goals nor the rest of the page, and the page says that it is there.
const { source, operations } = recorded.limits;
const operation = operations.goals_running;
const [good] = operation.objective.goals;
const goodText = `1 remote computer name (${good.target})`;

// Every field of a goal with every kind of value, and things that are no goal
const VALUES = { "no value": undefined, null: null, "a line break": "host.user\nname", "a yes": true, "a number": 1.5, "a list": [1], "an object": { a: 1 } };
const cases = [
  ...Object.keys(good).flatMap((field) => Object.entries(VALUES).map(([kind, value]) => [`${field} is ${kind}`, { ...good, count: 2, [field]: value }])),
  ...Object.entries(VALUES).map(([kind, value]) => [`the goal is ${kind}`, value]),
];

test("the goals of the server can be read, those with an odd name or number cannot", () => {
  const all = [...recorded.limits.objectives, ...recorded.older.objectives].flatMap(({ goals }) => goals);
  expect(all.length).toBeGreaterThan(10);
  expect(all.filter((goal) => !isReadable(goal))).toEqual([]);
  const unreadable = cases.filter(([, goal]) => !isReadable(goal)).map(([name]) => name);
  expect(unreadable).toEqual(expect.arrayContaining(["target is null", "target is a line break", "count is null", "value is an object", "the goal is null"]));
  expect(unreadable).not.toContain("value is a line break");
  expect(cases.length).toBeGreaterThanOrEqual(40);
});

describe.each(cases)("%s", (name, odd) => {
  const errors = [];
  const said = isReadable(odd) ? 0 : 1;
  const says = (text) => (text.includes(countUnreadable(1)) ? 1 : 0);
  const show = async (component, props) => {
    errors.length = 0;
    const wrapper = mount(component, { props, global: {
      plugins: [createTestingPinia({ createSpy: vi.fn })], config: { errorHandler: (error) => errors.push(error.message), warnHandler: () => {} },
    } });
    await flushPromises();
    return wrapper;
  };

  test.each([[[good, odd]], [[odd, good]]])("the rest is shown", async (goals) => {
    const objective = { ...operation.objective, goals };
    const progress = { ...operation.progress, goals: goals.map((goal) => (goal === good ? operation.progress.goals[0] : odd)) };
    for (const props of [{ objective, source }, { operation: { ...operation, objective, progress } }]) {
      const text = (await show(ObjectiveSummary, props)).text();
      expect(errors).toEqual([]);
      expect(text).toContain(goodText);
      expect(says(text)).toBe(said);
    }
  });

  test("the form asks for it again", async () => {
    const wrapper = await show(ObjectiveForm, { objective: { ...operation.objective, goals: [good, odd] }, facts: [], knowsLimits: true });
    await wrapper.find("form").trigger("submit");
    expect(errors).toEqual([]);
    expect(says(wrapper.text())).toBe(said);
    expect(wrapper.findAll(".goal")).toHaveLength(2);
    if (!said) return;
    // Nothing is sent before the line is filled in or removed
    expect(wrapper.emitted("save")).toBe(undefined);
    // The page asks for it only as long as the line is empty
    const line = () => wrapper.findAll(".goal")[1];
    await line().findAll("select")[0].setValue("other");
    const type = (text) => line().find(".fact").setValue(text);
    await type("host.user.name");
    expect(says(wrapper.text())).toBe(0);
    await type(" ");
    expect(says(wrapper.text())).toBe(1);
    await line().find("button").trigger("click");
    expect(says(wrapper.text())).toBe(0);
    // A new line is no lost one
    await wrapper.findAll("button").find((button) => button.text() === "Add another").trigger("click");
    expect(says(wrapper.text())).toBe(0);
    await line().find("button").trigger("click");
    await wrapper.find("form").trigger("submit");
    expect(errors).toEqual([]);
    expect(wrapper.emitted("save")[0][0].goals).toEqual([good]);
  });
});

test("a fact source never has everything while a goal cannot be read", () => {
  const facts = [{ trait: good.target, value: "alpha", score: 1 }];
  const odd = cases.map(([, goal]) => goal).filter((goal) => !isReadable(goal));
  expect(odd.length).toBeGreaterThanOrEqual(20);
  const meetsAll = (goals) => readSource(readObjective({ goals, run_every_step: false }), { facts }).meetsAll;
  const wanted = { ...good, count: 1, operator: "*" };
  expect(meetsAll([wanted])).toBe(true);
  odd.forEach((goal) => expect([goal, meetsAll([wanted, goal]), meetsAll([goal, wanted])]).toEqual([goal, false, false]));
});

test.each(Object.entries(VALUES))("a goal that can be read is shown, also when its progress is %s", (_, odd) => {
  const fact = operation.progress.goals[0].facts[0];
  const read = (progress) => readObjective({ goals: [{ ...good, achieved: false }] }, { ...operation, progress: { goals: [progress] } }).goals;
  [odd, { facts: odd }, { facts: [odd] }, { facts: [null, odd, fact] }].forEach((progress) => {
    expect(read(progress)).toEqual([expect.objectContaining({ text: goodText.replace(/ \(.*/, ""), isReached: false })]);
  });
  // The facts beside it still count
  expect(read({ facts: [null, fact] })[0]).toMatchObject({ state: expect.stringMatching(/^1 of /), values: [fact.value] });
});

test("the name of a fact can be any text, also a long one", () => {
  expect(countFacts(2, "a\nb")).toBe("2 a\nbs");
  expect(countFacts(2, "host.print.size")).toBe("2 sizes of a printed file");
  const start = performance.now();
  countFacts(2, "a ".repeat(100000));
  countFacts(2, "of ".repeat(100000));
  expect(performance.now() - start).toBeLessThan(2000);
});

// Every view, with all of these goals before and after those of the server
describe("the views", () => {
  const odd = cases.map(([, goal]) => goal).filter((goal) => !isReadable(goal));
  const spoil = (value, key) => {
    if (Array.isArray(value)) return key === "goals" ? [...odd, ...value, ...odd] : value.map((item) => spoil(item));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, spoil(item, name)]));
    return value;
  };
  // The profiles of this server use the objective that it has
  const answer = (path, data) => (/objectives/.test(path) ? data.map((objective) => ({ ...objective, id: operationAnswer.adversary.objective })) : data);
  const places = new Set();

  beforeAll(prepare);
  afterAll(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function findErrors(view, change, look = () => {}) {
    const errors = new Set();
    await explore(view, look, undefined, { answer: (path, data) => change(answer(path, data)), onError: (error, part) => errors.add(`${part?.$options.__file?.split("/").at(-1)}: ${error.message}`) });
    return errors;
  }

  test.each(Object.keys(views))("%s", async (name) => {
    const silent = new Set();
    const known = await findErrors(views[name], (data) => data);
    const found = await findErrors(views[name], spoil, () => {
      document.querySelectorAll(".objective").forEach((part) => {
        if (!part.querySelector(".goals, .wanted")) return;
        const place = (fileOf(part.parentElement) ?? name).split("/").at(-1);
        places.add(place);
        if (!part.textContent.includes(countUnreadable(2 * odd.length))) silent.add(place);
      });
    });
    expect([...found].filter((error) => !known.has(error))).toEqual([]);
    expect([...silent]).toEqual([]);
  }, 300000);

  test("the places were found", () => {
    // 5 today: the pages of objectives, profiles and operations, a new operation and a new schedule. The results have none of
    // their own, because the page of operations shows it above them.
    expect(places.size).toBeGreaterThanOrEqual(5);
  });
});
