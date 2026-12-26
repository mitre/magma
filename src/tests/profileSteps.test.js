import { reactive } from "vue";
import {
  addUse,
  copyStep,
  exportProfile,
  findDependencies,
  findVariables,
  importProfile,
  isListedBefore,
  missingValues,
  moveStep,
  newRow,
  readSteps,
  removeUse,
  replaceStep,
  setValue,
  skippedSystems,
  toSteps,
  unknownFields,
  writeSteps,
} from "../utils/profileSteps";

const command = (platform, text, name = "sh") => ({ platform, name, command: text });

const listFolder = {
  ability_id: "list-folder",
  name: "List: a folder",
  tactic: "discovery",
  technique_id: "T1083",
  technique_name: 'File and "Directory" Discovery',
  executors: [
    command("linux", "ls -la #{dir.path}\necho done"),
    command("windows", "Get-ChildItem #{dir.path}", "psh"),
  ],
};
const whoAmI = {
  ability_id: "who-am-i",
  name: "Who am I",
  tactic: "discovery",
  technique_id: "T1033",
  technique_name: "System Owner/User Discovery",
  executors: [command("linux", "whoami")],
};
const abilities = [listFolder, whoAmI];

const facts = (values) =>
  Object.entries(values).map(([trait, value]) => ({ trait, value }));
const step = (ability_id, executor_facts, more = {}) => ({
  ability_id,
  metadata: { ...more, executor_facts },
});
const folderStep = (step_id, linux) =>
  step("list-folder", { linux: facts({ "dir.path": linux }) }, { step_id });

const roundTrip = (steps) => writeSteps(readSteps(steps, abilities));

describe("reading and writing the steps of a profile", () => {
  const cases = {
    "an empty profile": [],
    "plain ability ids": ["who-am-i", "list-folder"],
    "plain ids that are there twice": ["who-am-i", "list-folder", "who-am-i"],
    "plain ids and steps with values": ["who-am-i", folderStep("a", "/etc")],
    "one ability three times": [
      folderStep("a", "/srv"),
      folderStep("b", "/var/log"),
      folderStep("c", "/home"),
    ],
    "rows of one group": [
      step("list-folder", { linux: facts({ "dir.path": "/a" }) }, { step_id: "a", group: "g" }),
      step("list-folder", { linux: facts({ "dir.path": "/b" }) }, { step_id: "b", group: "g" }),
    ],
    "abilities that are not on this server": [
      "gone",
      folderStep("a", "/etc"),
      step("gone-too", { linux: facts({ x: "1" }) }, { step_id: "b" }),
    ],
    "unknown fields": [
      {
        ability_id: "list-folder",
        label: "logs",
        metadata: {
          step_id: "a",
          note: { by: "me", tags: [1, null] },
          executor_facts: { linux: [{ trait: "dir.path", value: "/etc", score: 3 }] },
        },
      },
    ],
    "an object without values": [{ ability_id: "who-am-i", metadata: { step_id: "a" } }],
    "a system name with capitals": [step("list-folder", { Linux: facts({ "dir.path": "/etc" }) }, { step_id: "a" })],
    "a system the ability does not support": [step("who-am-i", { darwin: facts({ x: "1" }) }, { step_id: "a" })],
    "values that are not text, or empty": [
      step("list-folder", { linux: facts({ "dir.path": 7 }), windows: facts({ "dir.path": "" }), darwin: [] }, { step_id: "a" }),
    ],
    "steps in a form nobody knows": [
      null,
      5,
      { metadata: { note: 1 } },
      { ability_id: "who-am-i", metadata: 3 },
      { ability_id: "who-am-i", metadata: { step_id: "a", executor_facts: ["x"] } },
    ],
  };

  test.each(Object.entries(cases))("%s: come back as they were", (_, steps) => {
    const before = JSON.stringify(steps);
    expect(JSON.stringify(roundTrip(steps))).toBe(before);
    expect(JSON.stringify(steps)).toBe(before);
  });

  test("a row shows the ability, the step id, the group and the values per system", () => {
    const [row, unknown] = readSteps(
      [
        step(
          "list-folder",
          { linux: facts({ "dir.path": "/etc" }), windows: facts({ "dir.path": "C:\\Users" }) },
          { step_id: "a", group: "g" }
        ),
        "gone",
      ],
      abilities
    );
    expect(row).toMatchObject({ ability_id: "list-folder", known: true, step_id: "a", group: "g" });
    expect(row.ability).toBe(listFolder);
    expect(row.values).toEqual({
      linux: { "dir.path": "/etc" },
      windows: { "dir.path": "C:\\Users" },
    });
    expect(unknown).toMatchObject({ ability_id: "gone", known: false, values: {} });
    expect(row.row_id).not.toBe(unknown.row_id);
  });

  test("a step that is the same as before stays the same row, so that the table keeps its place", () => {
    const steps = ["who-am-i", step("list-folder", { linux: facts({ "dir.path": "/etc" }) }, { step_id: "a" }), "gone"];
    const before = readSteps(steps, abilities);
    const changed = [steps[0], step("list-folder", { linux: facts({ "dir.path": "/tmp" }) }, { step_id: "a" }), steps[2], "who-am-i"];
    const isSame = readSteps(changed, abilities, before).map(({ row_id }, index) => row_id === before[index]?.row_id);
    expect(isSame).toEqual([true, false, true, false]);
  });

  test("an object without a step id gets one and keeps the rest", () => {
    const values = { linux: facts({ "dir.path": "/etc" }) };
    const rows = readSteps([step("list-folder", values), { ability_id: "who-am-i" }], abilities);
    const steps = writeSteps(rows);
    expect(steps).toEqual([
      step("list-folder", values, { step_id: expect.any(String) }),
      { ability_id: "who-am-i", metadata: { step_id: expect.any(String) } },
    ]);
    expect(writeSteps(rows)).toEqual(steps);
    expect(roundTrip(steps)).toEqual(steps);
  });

  test("a new row is a plain id, or an object if the ability is there already", () => {
    const [old] = readSteps(["who-am-i"], abilities);
    const added = newRow(whoAmI);
    const object = { ability_id: "who-am-i", metadata: { step_id: expect.any(String) } };
    expect(writeSteps([added])).toEqual(["who-am-i"]);
    expect(writeSteps([old, added])).toEqual(["who-am-i", object]);
    expect(writeSteps([added, old])).toEqual([object, "who-am-i"]);
  });

  test("a step id is never used twice", () => {
    const other = step("who-am-i", { linux: facts({ x: "1" }) }, { step_id: "a" });
    const steps = roundTrip([folderStep("a", "/etc"), folderStep("a", "/srv"), other]);
    expect(steps[0]).toEqual(folderStep("a", "/etc"));
    expect(steps[1]).toEqual(folderStep(expect.any(String), "/srv"));
    expect(steps[2]).toEqual({ ...other, metadata: { ...other.metadata, step_id: expect.any(String) } });
    expect(new Set(steps.map((s) => s.metadata.step_id)).size).toBe(3);
  });
});

describe("changing rows", () => {
  const edit = (steps, change) => writeSteps(change(readSteps(steps, abilities)));

  test("a value for Linux does not touch Windows", () => {
    const both = step(
      "list-folder",
      { linux: facts({ "dir.path": "/etc" }), windows: facts({ "dir.path": "C:\\Users" }) },
      { step_id: "a" }
    );
    const [row] = readSteps([both], abilities);
    const [after] = writeSteps([setValue(row, "linux", "dir.path", "/srv")]);
    expect(writeSteps([row])).toEqual([both]);
    expect(after.metadata.executor_facts).toEqual({
      linux: facts({ "dir.path": "/srv" }),
      windows: facts({ "dir.path": "C:\\Users" }),
    });
  });

  test("the first value turns a plain id into an object, without values it is plain again", () => {
    const [row] = readSteps(["list-folder"], abilities);
    const filled = setValue(row, "linux", "dir.path", "/srv");
    expect(writeSteps([filled])).toEqual([folderStep(expect.any(String), "/srv")]);
    expect(writeSteps([setValue(filled, "linux", "dir.path", "  ")])).toEqual(["list-folder"]);
    expect(writeSteps([row])).toEqual(["list-folder"]);
    expect(edit([folderStep("a", "/etc")], ([r]) => [setValue(r, "linux", "dir.path", "")])).toEqual(["list-folder"]);
  });

  test("a change keeps unknown fields and leaves one value per variable", () => {
    const source = {
      ability_id: "list-folder",
      label: "logs",
      metadata: {
        note: "mine",
        executor_facts: {
          linux: [
            { trait: "dir.path", value: "/a", score: 3 },
            { trait: "dir.path", value: "/b" },
            { trait: "other", value: "x" },
          ],
          windows: [{ trait: "dir.path", value: 7 }],
        },
      },
    };
    const [after] = edit([source], ([row]) => [setValue(row, "linux", "dir.path", "/srv")]);
    expect(after).toEqual({
      ability_id: "list-folder",
      label: "logs",
      metadata: {
        note: "mine",
        step_id: expect.any(String),
        executor_facts: {
          linux: [
            { trait: "dir.path", value: "/srv", score: 3 },
            { trait: "other", value: "x" },
          ],
          windows: [{ trait: "dir.path", value: 7 }],
        },
      },
    });
  });

  test("a change replaces a system name with capitals", () => {
    const steps = [step("list-folder", { Linux: facts({ "dir.path": "/etc", x: "1" }) }, { step_id: "a" })];
    const [after] = edit(steps, ([row]) => [setValue(row, "linux", "dir.path", "/srv")]);
    expect(after.metadata.executor_facts).toEqual({ linux: facts({ "dir.path": "/srv", x: "1" }) });
  });

  test("a copy can be changed, moved and removed without touching the other row", () => {
    const [row] = readSteps([folderStep("a", "/etc")], abilities);
    const [copied] = copyStep(toSteps([row])[0]);
    const copy = setValue(copied, "linux", "dir.path", "/srv");
    expect(copy.row_id).not.toBe(row.row_id);

    const [first, second] = writeSteps([row, copy]);
    expect(first).toEqual(folderStep("a", "/etc"));
    expect(second).toEqual(folderStep(expect.any(String), "/srv"));
    expect(second.metadata.step_id).not.toBe("a");
    expect(writeSteps([copy, row])).toEqual([second, first]);
    expect(writeSteps([row])).toEqual([first]);
    expect(writeSteps([copy])).toEqual([second]);
  });

  test("works with the reactive rows of a store", () => {
    const rows = reactive(readSteps([folderStep("a", "/etc"), "list-folder"], abilities));
    rows.push(...copyStep(toSteps(rows)[0]));
    rows[2].values.linux["dir.path"] = "/srv";
    expect(writeSteps(rows).map((s) => s.metadata?.executor_facts.linux[0].value)).toEqual(["/etc", undefined, "/srv"]);
  });
});

describe("the steps on the screen", () => {
  const ids = (rows) => rows.map((row) => row.row_id);
  const grouped = (step_id, group, ability_id = "list-folder") => ({ ability_id, metadata: { step_id, group } });

  test("neighbours of one group and ability are one step", () => {
    const rows = readSteps(
      [grouped("a", "g"), grouped("b", "g"), "who-am-i", grouped("c", "g"), grouped("d", "g", "who-am-i"), "list-folder", "list-folder"],
      abilities
    );
    expect(toSteps(rows).map((s) => s.rows.length)).toEqual([2, 1, 1, 1, 1, 1]);
    expect(toSteps(rows)[0]).toMatchObject({ id: rows[0].row_id, ability: listFolder, known: true });
  });

  test("a step moves with all its uses", () => {
    const rows = readSteps([grouped("a", "g"), grouped("b", "g"), "who-am-i", "gone"], abilities);
    const [a, b, who, gone] = ids(rows);
    expect(ids(moveStep(rows, 0, 1))).toEqual([who, a, b, gone]);
    expect(ids(moveStep(rows, 2, 0))).toEqual([gone, a, b, who]);
    expect(ids(rows)).toEqual([a, b, who, gone]);
  });

  test("a step can be replaced and removed, the others stay", () => {
    const rows = readSteps(["who-am-i", "gone", "who-am-i"], abilities);
    const [first, gone, last] = rows;
    const added = newRow(listFolder);
    expect(replaceStep(rows, gone.row_id, [gone, added])).toEqual([first, gone, added, last]);
    expect(replaceStep(rows, first.row_id, [])).toEqual([gone, last]);
  });

  test("uses are added and removed, one use alone is not a group", () => {
    const [row] = readSteps([folderStep("a", "/etc")], abilities);
    const two = addUse([row]);
    expect(two.map((r) => r.values)).toEqual([{ linux: { "dir.path": "/etc" } }, {}]);
    expect(toSteps(two)).toHaveLength(1);
    const three = addUse(two);
    expect(toSteps(three)).toHaveLength(1);
    expect(three[2].group).toBe(two[0].group);
    expect(removeUse(three, three[0].row_id)).toEqual(three.slice(1));
    expect(writeSteps(removeUse(two, two[1].row_id))).toEqual([folderStep("a", "/etc")]);
    expect(row.group).toBeUndefined();
  });

  test("a copy of a step with several uses is a group of its own", () => {
    const rows = addUse(readSteps([folderStep("a", "/etc")], abilities));
    const copy = copyStep(toSteps(rows)[0]);
    expect(copy.map((r) => r.values)).toEqual(rows.map((r) => r.values));
    expect(toSteps([...rows, ...copy]).map((s) => s.rows.length)).toEqual([2, 2]);
  });

  test("a plain id that is listed again is marked, the server runs it once", () => {
    const rows = readSteps(["who-am-i", "who-am-i", folderStep("a", "/etc"), "list-folder"], abilities);
    expect(rows.map((row) => isListedBefore(rows, row))).toEqual([false, true, false, false]);
    const copies = [...rows, ...copyStep(toSteps(rows)[0])];
    expect(isListedBefore(copies, copies[4])).toBe(false);
  });

  test("fields that the server does not know are named", () => {
    const steps = ["who-am-i", folderStep("a", "/etc"), { ability_id: "gone", label: 1, metadata: { group: "g", note: 2 } }];
    expect(readSteps(steps, abilities).map(unknownFields)).toEqual([[], [], ["label", "note"]]);
  });

  test("dependencies belong to a step, not to its ability", () => {
    const finds = { ability_id: "finds", requirements: [], executors: [{ parsers: [{ parserconfigs: [{ source: "user" }] }] }] };
    const needs = { ability_id: "needs", requirements: [{ relationship_match: [{ source: "user" }] }], executors: [] };
    const steps = toSteps(readSteps(["needs", "finds", grouped("a", "", "needs"), "gone"], [finds, needs]));
    const [early, finder, late] = steps.map((s) => s.id);
    expect(findDependencies(steps)).toEqual([
      { collects: [], requires: ["user"], unmet: ["user"], needs: [], unlocks: [] },
      { collects: ["user"], requires: [], unmet: [], needs: [], unlocks: [late] },
      { collects: [], requires: ["user"], unmet: [], needs: [finder], unlocks: [] },
      { collects: [], requires: [], unmet: [], needs: [], unlocks: [] },
    ]);
    expect(early).not.toBe(late);
  });
});

describe("the variables of an ability", () => {
  test("are found per system, once, without filters", () => {
    const ability = {
      executors: [
        command("linux", "cat #{host.file.path[filters(technique=T1005,max=3)]} #{host.file.path} #{b}"),
        command("windows", "type #{c}", "cmd"),
        command("windows", "gc #{c} #{d}", "psh"),
        command("darwin", null),
      ],
    };
    expect(findVariables(ability)).toEqual({
      linux: ["host.file.path", "b"],
      windows: ["c", "d"],
      darwin: [],
    });
  });

  test("do not include what the server fills in itself", () => {
    const own = ["paw", "server", "group", "location", "exe_name", "upstream_dest", "origin_link_id", "exfil",
      "payload", "payload:6d0b", "app.contact.http"];
    const text = own.concat("server_ip", "payload_path").map((name) => `#{${name}}`).join(" ");
    expect(findVariables({ executors: [command("linux", text)] })).toEqual({
      linux: ["server_ip", "payload_path"],
    });
  });

  test("do not include a system that a step cannot have values for", () => {
    const executors = [command("unknown", "curl #{url}"), command("linux", "ls #{dir.path}")];
    expect(findVariables({ executors })).toEqual({ linux: ["dir.path"] });
  });

  test("an unknown ability has none", () => {
    expect(findVariables(undefined)).toEqual({});
  });

  test("missing values are listed per system", () => {
    const [row, who, unknown] = readSteps([folderStep("a", "/etc"), "who-am-i", "gone"], abilities);
    expect(missingValues(row)).toEqual({ windows: ["dir.path"] });
    expect(missingValues(setValue(row, "windows", "dir.path", "C:\\"))).toEqual({});
    expect(missingValues(setValue(row, "linux", "dir.path", " "))).toEqual({
      linux: ["dir.path"],
      windows: ["dir.path"],
    });
    expect(missingValues(who)).toEqual({});
    expect(missingValues(unknown)).toEqual({});
  });

  test("a value for one system only leaves out the others", () => {
    const [row, plain] = readSteps([folderStep("a", "/etc"), "list-folder"], abilities);
    expect(skippedSystems(row)).toEqual({ windows: ["dir.path"] });
    expect(skippedSystems(setValue(row, "windows", "dir.path", "C:\\"))).toEqual({});
    expect(skippedSystems(plain)).toEqual({});
  });
});

describe("export and import", () => {
  const profile = (more) => ({
    adversary_id: "p-1",
    name: "Look around",
    description: "First: look",
    objective: "o-1",
    tags: ["lab", "yes"],
    atomic_ordering: ["who-am-i", folderStep("a", "/srv"), folderStep("b", "/var/log"), folderStep("c", "/home")],
    ...more,
  });

  test("one ability three times, tags and objective come back, the plugin is left out", () => {
    expect(importProfile(exportProfile(profile({ plugin: "stockpile" }), abilities))).toEqual(profile());
    expect(importProfile(exportProfile(profile(), abilities))).toEqual(profile());
  });

  test("unknown abilities and unknown fields come back", () => {
    const steps = ["gone", { ability_id: "gone", label: "x", metadata: { step_id: "a", note: { n: 1, list: [true, null] } } }];
    expect(importProfile(exportProfile(profile({ atomic_ordering: steps }), [])).atomic_ordering).toEqual(steps);
  });

  test.each([
    "a: b", "#no comment", "'single' \"double\"", "two\nlines\n", "\ttab\r\n", "naïve 日本 \u{1F600}", "C:\\Users\\new",
    "- item", "yes", "null", "~", "007", "12:30", "2026-12-22", "1e3", " spaces ", "#{dir.path}", "{a: 1}", "*x", "__proto__",
  ])("the text %j stays the same everywhere", (text) => {
    const odd = profile({
      name: text,
      description: text,
      tags: [text],
      atomic_ordering: [step(text, { linux: facts({ [text]: text }) }, { step_id: text, group: text, note: text })],
    });
    expect(importProfile(exportProfile(odd, abilities))).toEqual(odd);
  });

  test("text that a YAML 1.1 reader takes for something else is quoted", () => {
    const text = exportProfile(profile({ name: "yes", description: "12:30" }), []);
    expect(text).toContain('name: "yes"');
    expect(text).toContain('description: "12:30"');
  });

  test("the file describes each ability once", () => {
    const text = exportProfile(profile(), abilities);
    expect(text.match(/^ {2}list-folder:/gm)).toHaveLength(1);
    expect(text).toContain("echo done");
  });

  test("reads the file format of older versions", () => {
    const old = [
      "id: p-1", "name: Old", "description: An old one", "objective: o-1", "atomic_ordering:",
      "- who-am-i", "- 0123", "- who-am-i", "abilities:",
      // Older versions wrote this part without quotes and repeated it for each use
      " who-am-i:", "  name:  Who: am I", "  executors: ", "   - sh:", "     platform: linux", "     command: |", "       whoami",
      " who-am-i:", "  name:  [Who", "",
    ].join("\n");
    expect(importProfile(old)).toEqual({
      adversary_id: "p-1",
      name: "Old",
      description: "An old one",
      objective: "o-1",
      atomic_ordering: ["who-am-i", "0123", "who-am-i"],
    });
    expect(importProfile("name: Empty\natomic_ordering:\nabilities:\n").atomic_ordering).toEqual([]);
  });

  test("the descriptions are not mixed up with the steps", () => {
    const text = "name: x\natomic_ordering:\n- a\nabilities:\n- b\n";
    expect(importProfile(text).atomic_ordering).toEqual(["a"]);
  });

  test("values without quotes are read as text", () => {
    const text = "name: 5\natomic_ordering:\n- ability_id: 12\n  metadata:\n    executor_facts:\n      linux:\n      - {trait: n, value: 010}\n      - {trait: e, value: }\n";
    expect(importProfile(text)).toEqual({
      name: "5",
      atomic_ordering: [step("12", { linux: facts({ n: "010", e: "" }) })],
    });
  });
});

describe("import refuses with a clear message", () => {
  const withStep = (text) => `name: x\natomic_ordering:\n- ${text}\n`;
  const withFacts = (text) => withStep(`{ability_id: a, metadata: {executor_facts: ${text}}}`);
  const nested = (open, close) => `name: x\natomic_ordering: ${open.repeat(10000)}${close.repeat(10000)}`;

  test.each([
    ["nothing", "", "no profile"],
    ["a list", "- a\n- b", "no profile"],
    ["plain text", "hello", "no profile"],
    ["no text at all", undefined, "no profile"],
    ["only descriptions", "abilities:\n a:\n  name: x", "no profile"],
    ["a colon in plain text", "name: x\ndescription: a: b\natomic_ordering: []", "line 2"],
    ["two profiles in one file", "name: x\natomic_ordering: []\nabilities: {}\n---\nname: y", "multiple documents"],
    ["the same field twice", "name: x\nname: y\natomic_ordering: []", "unique"],
    ["no name", "atomic_ordering: []", '"name"'],
    ["a name that is not text", "name: [a]\natomic_ordering: []", '"name"'],
    ["tags that are not a list", "name: x\ntags: a\natomic_ordering: []", '"tags"'],
    ["a tag that is not text", "name: x\ntags: [[a]]\natomic_ordering: []", '"tags"'],
    ["no steps", "name: x", '"atomic_ordering"'],
    ["the older phases", "name: x\nphases:\n  1:\n  - a", '"atomic_ordering"'],
    ["steps that are not a list", "name: x\natomic_ordering: {a: 1}", '"atomic_ordering"'],
    ["an empty step", withStep(""), "Step 1"],
    ["a step that is a list", withStep("[a]"), "Step 1"],
    ["a step without an ability", withStep("{metadata: {}}"), '"ability_id"'],
    ["an ability that is not text", withStep("{ability_id: {a: 1}}"), '"ability_id"'],
    ["metadata that is not an object", withStep("{ability_id: a, metadata: [1]}"), '"metadata"'],
    ["a step id that is not text", withStep("{ability_id: a, metadata: {step_id: [1]}}"), '"step_id"'],
    ["values that are not per system", withFacts("[{trait: a, value: b}]"), '"executor_facts"'],
    ["values that are not a list", withFacts("{linux: {trait: a, value: b}}"), "linux"],
    ["a value without a trait", withFacts("{linux: [{value: b}]}"), '"trait"'],
    ["a value that is not text", withFacts("{linux: [{trait: a, value: {b: 1}}]}"), '"value"'],
    ["two values for one variable", withFacts("{linux: [{trait: a, value: b}, {trait: a, value: c}]}"), '"a" twice'],
    ["a step id used twice", withStep("{ability_id: a, metadata: {step_id: s}}\n- {ability_id: b, metadata: {step_id: s}}"), '"s"'],
    ["__proto__ as a field", withStep("{ability_id: a, __proto__: {polluted: 1}}"), '"__proto__"'],
    ["__proto__ as a system", withFacts("{__proto__: [{trait: a, value: b}]}"), '"__proto__"'],
    ["constructor deep inside", withStep("{ability_id: a, metadata: {x: [{constructor: {prototype: 1}}]}}"), '"constructor"'],
    ["a tag that builds objects", withStep("!!python/object:os.system x"), "line 3"],
    ["very deep lists", nested("[", "]"), "nested too deeply"],
    ["very deep objects", nested("{a: ", "}"), "nested too deeply"],
    ["very deep blocks", `name: x\natomic_ordering:\n${"- ".repeat(10000)}a`, "Cannot read"],
    ["a list that holds itself", "name: x\natomic_ordering: &a [*a]", "nested too deeply"],
    ["aliases that multiply", `name: x\nb0: &b0 [x]\n${Array.from({ length: 30 }, (_, i) => `b${i + 1}: &b${i + 1} [*b${i}, *b${i}, *b${i}]`).join("\n")}\natomic_ordering: *b30`, "Cannot read"],
    ["a huge file", `name: ${"x".repeat(300000)}`, "too large"],
  ])("%s", (_, text, message) => {
    let error;
    try {
      importProfile(text);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain(message);
    expect(error.message.length).toBeLessThan(250);
    expect({}.polluted).toBeUndefined();
  });
});
