import recorded from "./fixtures/objectivesRecorded.json";
import { countFacts, factName, listFacts } from "@/utils/factNames";
import { checkForm, readForm, writeObjective } from "@/utils/objectiveForm";

const { limits: server, older } = recorded;
const goal = (fields) => ({ target: "host.user.name", operator: "==", value: "7", count: 1, ...fields });
const form = (fields) => ({ ...readForm({ name: "Users", goals: [goal()] }), ...fields });
const names = (objectives) => objectives.map((objective) => [objective.name, objective]);

// Type: opening something and saving it unchanged changes it on the server. ObjectivesView.test.js does the same on the page.
describe("opening and saving without a change gives the same objective back", () => {
  test.each(names(server.objectives))("%s", (_, objective) => {
    // An empty text stands for limits that the server cannot read. It does not take the text back.
    expect(writeObjective(readForm(objective), objective, true)).toEqual(objective.limits === "" ? { ...objective, limits: {} } : objective);
  });

  // On such a server, an objective without goals runs nothing. The form asks what is meant.
  test.each(names(older.objectives.filter(({ goals }) => goals.length)))("%s, older server", (_, objective) => {
    expect(writeObjective(readForm(objective), objective, false)).toEqual(objective);
  });

  test("a goal next to the one of the default objective", () => {
    const [endless] = server.objectives.find(({ name }) => name === "default").goals;
    const mixed = { id: "o", name: "Mixed", description: "", goals: [endless, goal()], limits: {}, run_every_step: false };
    expect(writeObjective(readForm(mixed), mixed, true)).toEqual(mixed);
    expect(checkForm(readForm(mixed), mixed)).toBe("");
  });
});

test("the form does not change the stored objective before it is saved", () => {
  const [stored] = server.objectives.filter(({ goals }) => goals.length > 1);
  const before = structuredClone(stored);
  const opened = readForm(stored);
  opened.name = "Changed";
  opened.goals.forEach((line) => Object.assign(line, { target: "a.b", operator: "in", value: "x", count: 9 }));
  opened.goals.pop();
  writeObjective(opened, stored, true);
  expect(stored).toEqual(before);
});

test("spaces around what is typed are not sent", () => {
  const typed = form({ name: " Users ", description: " Who? ", goals: [goal({ target: " host.user.name ", value: " 7 " })] });
  expect(writeObjective(typed, null, false)).toEqual({ name: "Users", description: "Who?", goals: [goal()] });
});

test("after every step: what every server understands as run everything", () => {
  const [endless] = older.objectives.find(({ name }) => name === "default").goals;
  const { achieved, ...everyStep } = endless;
  expect(achieved).toBe(false);
  expect(writeObjective(form({ stopWhen: "end" }), null, false).goals).toEqual([everyStep]);
});

test("limits: only those that are there, and none for a server without them", () => {
  expect(writeObjective(form({ max_steps: 5 }), { limits: { max_steps: 9, max_minutes: 9 } }, true).limits).toEqual({ max_steps: 5 });
  expect(writeObjective(form({ max_steps: 5 }), null, false)).not.toHaveProperty("limits");
});

test("an objective without goals: every step, on an older server the user has to choose", () => {
  const withoutGoals = ({ objectives }) => objectives.find(({ name }) => name === "No goals");
  expect(readForm(withoutGoals(server)).stopWhen).toBe("end");
  expect(readForm(withoutGoals(older)).stopWhen).toBe("");
  expect(readForm(null).stopWhen).toBe("");
});

test.each([
  [{ name: " " }, "name"],
  [{ name: " default" }, 'The server uses the name "default" itself.'],
  [{ stopWhen: "" }, "Choose when"],
  [{ goals: [] }, "Add something"],
  [{ goals: [goal({ target: " " })] }, "Choose what to find"],
  [{ goals: [goal({ count: "" })] }, "How many"],
  [{ goals: [goal(), goal({ count: 0 })] }, "Line 2: how many"],
  [{ goals: [goal({ value: "" })] }, "Type a value"],
  [{ goals: [goal(), goal({ operator: ">", value: "many" })] }, 'Line 2: "is above" needs a number'],
])("a form that cannot be saved says why: %j", (fields, text) => {
  expect(checkForm(form(fields), null)).toContain(text);
});

// Type: the form accepts a goal that the server can never meet
test("a comparison takes only what the server reads as a number", () => {
  const { cases, operators } = recorded.conditions;
  const comparing = operators.filter((operator) => /[<>]/.test(operator));
  expect(comparing.length).toBeGreaterThanOrEqual(4);
  const values = [...new Set(cases.map(([, value]) => value))];
  const isNumber = (value) => cases.some(([operator, other, , met]) => comparing.includes(operator) && other === value && met);
  expect(values.map((value) => [value, comparing.every((operator) => checkForm(form({ goals: [goal({ operator, value })] })) === "")]))
    .toEqual(values.map((value) => [value, isNumber(value)]));
  expect(checkForm(form({ goals: [goal({ operator: ">", value: "0x10" })] }))).toContain("needs a number");
});

test("a form that can be saved", () => {
  expect(checkForm(form())).toBe("");
  expect(checkForm(form({ stopWhen: "end", goals: [] }))).toBe("");
  expect(checkForm(form({ goals: [goal({ operator: "*", value: "" })] }))).toBe("");
});

test("names of facts in the singular and the plural", () => {
  expect(countFacts(1, "host.user.name")).toBe("1 user name");
  expect(countFacts(2, "remote.host.ip")).toBe("2 remote computer addresses");
  expect(countFacts(2, "host.print.size")).toBe("2 sizes of a printed file");
  expect(countFacts(2, "remote.host.share")).toBe("2 shared folders on a remote computer");
  expect(countFacts(2, "host.process.guid")).toBe("2 process ids (GUID)");
  expect(factName("lab.door_code")).toBe("lab door code");
});

test("facts to choose from: found by abilities first, then those of the sources", () => {
  const facts = listFacts(server.abilities, [server.source, { facts: [{ trait: "a.b" }] }, {}]);
  expect(facts).toEqual([
    { trait: "file.size", name: "File size", foundBy: ["Show a size"] },
    { trait: "remote.host.fqdn", name: "Remote computer name", foundBy: ["Show the computer"] },
    { trait: "host.user.name", name: "User name", foundBy: ["List the users", "Show the user"] },
    { trait: "a.b", name: "A b", foundBy: [] },
  ]);
  // An ability finds both sides of a relation
  const parsers = [{ parserconfigs: [{ source: "host.user.name", edge: "", target: "domain.user.name" }] }];
  expect(listFacts([{ name: "Who", executors: [{ parsers }, {}] }], []).map(({ trait }) => trait)).toEqual(["domain.user.name", "host.user.name"]);
});
