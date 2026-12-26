import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { axe, toHaveNoViolations } from "jest-axe";
import { vi } from "vitest";
import { parseAllDocuments } from "yaml";
import StepForm from "../components/adversaries/StepForm.vue";
import StepValues from "../components/adversaries/StepValues.vue";
import { isFoundOnly } from "../utils/knownValues";
import { readSteps, skippedSystems, toSteps, writeSteps } from "../utils/profileSteps";
// Answers of a server to GET /api/v2/sources and /api/v2/abilities, only a few entries of each
import recorded from "./fixtures/knownValuesAnswer.json";

expect.extend(toHaveNoViolations);

const [other, lab, basic] = recorded.sources;
const [, one, found] = recorded.abilities;
const special = "a*b $HOME 'x' \"y\"";
const systems = ["darwin", "linux", "windows"];
const forAll = (names, values) => Object.fromEntries(names.map((system) => [system, values]));

const withFacts = (source, values, trait = "values.user") => ({
  ...source, facts: values.map((value) => ({ ...lab.facts[0], trait, value, score: 1 })),
});

let wrapper;
const answer = (sources) => ({ get: vi.fn(async () => ({ data: sources })) });

async function openForm(steps, abilities, $api = answer(recorded.sources), initialState = {}) {
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false, initialState });
  const [step] = toSteps(readSteps(steps, abilities));
  wrapper = mount(StepForm, { attachTo: document.body, props: { step }, global: { plugins: [pinia], provide: { $api } } });
  await flushPromises();
  return $api;
}
afterEach(() => wrapper?.unmount());

const known = () => wrapper.find("[aria-labelledby=known-values-title]");
const group = (trait) => known().findAll("fieldset").find((element) => element.find("legend").text() === trait);
const labels = (trait) => group(trait).findAll("label");
const box = (trait, value) => labels(trait).find((label) => label.find(".value").text() === value).find("input");
const tick = (trait, value) => box(trait, value).setValue(true);
const addButton = () => known().find("button");
const message = () => known().find("[role=status]").text();
const firstField = (use) => wrapper.findAll(".use-values")[use - 1].find("input").element;
const choose = (source) => known().find("select").setValue(source.id);
const footButton = (label) => wrapper.findAll(".modal-card-foot button").find((button) => button.text() === label);
const type = (trait, value, use = 1) => Promise.all(
  wrapper.findAll(`input[aria-label^="${trait} on "][aria-label$=", use ${use}"]`).map((field) => field.setValue(value))
);

async function done() {
  await wrapper.find("form").trigger("submit");
  return wrapper.emitted("done").at(-1)[0];
}
// The steps as the server gets them, as { darwin: { "values.user": "admin" } }
const saved = (rows) => JSON.parse(JSON.stringify(writeSteps(rows))).map(({ metadata }) => Object.fromEntries(
  Object.entries(metadata.executor_facts).map(([system, facts]) => [system, Object.fromEntries(facts.map(({ trait, value }) => [trait, value]))])
));

describe("the known values in the step form", () => {
  test("are those of the chosen source: the highest score first, each once, none without a value", async () => {
    const $api = await openForm(["values-two"], recorded.abilities);
    expect($api.get.mock.calls).toEqual([["/api/v2/sources"]]);
    expect(known().findAll("option").map((option) => option.text())).toEqual(["Another lab (1 value)", "Lab (6 values)"]);
    expect(group("values.place").text()).toContain("No value in this source");
    await choose(lab);
    expect(labels("values.user").map((label) => label.text().replace(/\s+/g, " "))).toEqual(["j smith", "admin", special, "test score 0, runs only if ticked"]);
    expect(labels("values.place").map((label) => label.text())).toEqual(["dc01.lab.local", "web01.lab.local"]);
  });

  test("of the source basic come first", async () => {
    await openForm(["values-two"], recorded.abilities, answer([other, { ...withFacts(basic, ["x"]) }]));
    expect(known().find("select").element.value).toBe(basic.id);
  });

  test("give a use for every pair, on every system, and fill the empty use", async () => {
    await openForm(["values-two"], recorded.abilities);
    await choose(lab);
    expect(addButton().element.disabled).toBe(true);
    await tick("values.user", "test");
    await tick("values.user", "j smith");
    expect(addButton().text()).toBe("Add 2 uses");
    await tick("values.place", "web01.lab.local");
    await tick("values.place", "dc01.lab.local");
    expect(addButton().text()).toBe("Add 4 uses");
    await addButton().trigger("click");
    await flushPromises();
    expect(document.activeElement).toBe(firstField(1));
    expect(addButton().text()).toBe("Add uses");
    const rows = await done();
    expect(saved(rows)).toEqual(
      ["j smith", "test"].flatMap((user) => ["dc01.lab.local", "web01.lab.local"].map((place) => forAll(systems, { "values.user": user, "values.place": place })))
    );
    expect(new Set(rows.map((row) => row.group)).size).toBe(1);
    expect(new Set(writeSteps(rows).map((step) => step.metadata.step_id)).size).toBe(4);
  });

  test("go to a new use, which keeps the last value of the other variables", async () => {
    const executor_facts = Object.fromEntries(systems.map((system) => [system, [{ trait: "values.place", value: `on ${system}` }, { trait: "values.user", value: "typed" }]]));
    const step = { ability_id: "values-two", metadata: { step_id: "a", executor_facts } };
    await openForm([step], recorded.abilities);
    await tick("values.user", "other");
    expect(addButton().text()).toBe("Add 1 use");
    await addButton().trigger("click");
    await flushPromises();
    expect(document.activeElement).toBe(firstField(2));
    const rows = await done();
    expect(writeSteps(rows)[0].metadata.step_id).toBe("a");
    expect(saved(rows)).toEqual(["typed", "other"].map((user) => (
      Object.fromEntries(systems.map((system) => [system, { "values.place": `on ${system}`, "values.user": user }]))
    )));
  });

  // An empty variable runs every known value, also those without a tick
  test("fill the uses without a value for their variable, each once", async () => {
    await openForm(["values-two"], recorded.abilities);
    await choose(lab);
    await type("values.place", "typed");
    await tick("values.user", "admin");
    expect(addButton().text()).toBe("Add 1 use");
    await addButton().trigger("click");
    expect(saved(await done())).toEqual([forAll(systems, { "values.user": "admin", "values.place": "typed" })]);

    // The users first, then the place, and an empty use beside them
    wrapper.unmount();
    await openForm(["values-two"], recorded.abilities);
    await choose(lab);
    await tick("values.user", "j smith");
    await tick("values.user", "admin");
    await addButton().trigger("click");
    await wrapper.findAll("button").find((button) => button.text() === "Add another use").trigger("click");
    await tick("values.user", "admin");
    await tick("values.place", "dc01.lab.local");
    expect(addButton().text()).toBe("Add 2 uses");
    await addButton().trigger("click");
    await flushPromises();
    expect(document.activeElement).toBe(firstField(1));
    expect(saved(await done())).toEqual(["j smith", "admin"].map((user) => forAll(systems, { "values.user": user, "values.place": "dc01.lab.local" })));
  });

  test("keep a typed value of a ticked variable and get a use of their own", async () => {
    await openForm(["values-two"], recorded.abilities);
    await choose(lab);
    await type("values.place", "typed");
    await tick("values.user", "admin");
    await tick("values.place", "dc01.lab.local");
    await addButton().trigger("click");
    expect(saved(await done())).toEqual(["typed", "dc01.lab.local"].map((place) => forAll(systems, { "values.user": "admin", "values.place": place })));
  });

  test("are not added again, and can still be changed", async () => {
    await openForm(["values-one"], recorded.abilities);
    await tick("values.user", "other");
    await addButton().trigger("click");
    await tick("values.user", "other");
    expect(addButton().element.disabled).toBe(true);
    expect(message()).toBe("The step has these values already.");
    await wrapper.find("input[aria-label='values.user on Linux, use 1']").setValue("typed");
    expect(addButton().text()).toBe("Add 1 use");
    expect(saved(await done())).toEqual([
      { darwin: { "values.user": "other" }, linux: { "values.user": "typed" } },
      forAll(["darwin", "linux"], { "values.user": "other" }),
    ]);
  });

  test("lose their ticks with another source", async () => {
    await openForm(["values-one"], recorded.abilities);
    await tick("values.user", "other");
    await choose(lab);
    await choose(other);
    expect(box("values.user", "other").element.checked).toBe(false);
    expect(addButton().text()).toBe("Add uses");
  });

  test("have no ticks when only the agent can find them", async () => {
    await openForm(["values-found"], recorded.abilities);
    await choose(lab);
    expect(group("values.user").text()).toBe("values.user" + "Only takes a value that the same agent found. Leave it empty.");
    expect(group("values.user").find("input").exists()).toBe(false);
    expect(labels("values.place")).toHaveLength(2);

    const onlyFound = { ...one, requirements: found.requirements };
    const $api = answer(recorded.sources);
    wrapper.unmount();
    await openForm(["values-one"], [onlyFound], $api);
    expect($api.get).not.toHaveBeenCalled();
    expect(known().find("button").exists()).toBe(false);
  });

  test("that are many can be searched, a ticked one stays in sight, and 50 uses is the most", async () => {
    const list = (length, name) => Array.from({ length }, (_, i) => `${name}-${i}`);
    const many = { ...lab, facts: [...withFacts(lab, list(230, "user")).facts, ...withFacts(lab, list(10, "place"), "values.place").facts] };
    await openForm(["values-two"], recorded.abilities, answer([many, withFacts(other, list(10, "user"))]));
    expect(known().find("input[type=search]").exists()).toBe(false);
    await choose(many);
    expect(labels("values.user")).toHaveLength(200);
    expect(group("values.user").find(".help").text()).toBe("200 of 230 shown");
    for (const place of list(5, "place")) await tick("values.place", place);
    const search = known().find("input[type=search]");
    await search.setValue("USER-22");
    expect(labels("values.user")).toHaveLength(11);
    expect(labels("values.place")).toHaveLength(5);

    for (let i = 220; i < 230; i++) await tick("values.user", `user-${i}`);
    expect(addButton().text()).toBe("Add 50 uses");
    await tick("values.user", "user-22");
    expect(addButton().element.disabled).toBe(true);
    expect(message()).toBe("55 uses. The most is 50 at once.");

    // Neither way out drops them without a word
    for (const leave of [() => wrapper.find("form").trigger("submit"), () => footButton("Edit Ability").trigger("click")]) {
      document.activeElement.blur();
      await leave();
      expect(wrapper.emitted("done") ?? wrapper.emitted("edit-ability")).toBeUndefined();
      expect(document.activeElement).toBe(known().find("[role=status]").element);
    }

    await search.setValue("nothing");
    expect(labels("values.user")).toHaveLength(11);
    await search.setValue("");
    expect(labels("values.user").at(-1).text()).toBe("user-229");
  }, 20000);

  test("say when there are none and when the server refuses", async () => {
    await openForm(["values-one"], recorded.abilities, answer([basic]));
    expect(known().text()).toContain("No fact source has a value for these variables.");
    expect(addButton().exists()).toBe(false);

    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    wrapper.unmount();
    await openForm(["values-one"], recorded.abilities, { get: vi.fn(async () => { throw { request: {} }; }) });
    expect(known().find("[role=alert]").text()).toBe("The fact sources cannot be read. The server does not answer.");
  });

  test("are not shown for an ability without variables", async () => {
    await openForm(["plain"], [{ ...one, ability_id: "plain", executors: [{ ...one.executors[0], command: "whoami" }] }]);
    expect(known().exists()).toBe(false);
  });

  test("are added on the way out, too", async () => {
    const $api = answer([withFacts(lab, ["admin"])]);
    for (const event of ["done", "edit-ability"]) {
      wrapper?.unmount();
      await openForm(["values-one"], recorded.abilities, $api);
      await tick("values.user", "admin");
      await (event === "done" ? wrapper.find("form").trigger("submit") : footButton("Edit Ability").trigger("click"));
      expect(saved(wrapper.emitted(event).at(-1)[0])).toEqual([forAll(["darwin", "linux"], { "values.user": "admin" })]);
    }
  });

  test("are read again, however old the list of an earlier visit is", async () => {
    await openForm(["values-one"], recorded.abilities, answer([withFacts(other, ["new"])]), { sourceStore: { sources: [other] } });
    expect(labels("values.user").map((label) => label.text())).toEqual(["new"]);
  });

  test("come first for the keyboard, right after the title", async () => {
    await openForm(["values-two"], recorded.abilities);
    expect(document.activeElement).toBe(wrapper.find("#step-form-title").element);
    expect(wrapper.find("input, select, button").element).toBe(known().find("select").element);
    const press = (shiftKey) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey, cancelable: true, bubbles: true }));
    // Forward is up to the browser, backward stays in the window
    expect(press(false)).toBe(true);
    expect(press(true)).toBe(false);
    expect(document.activeElement).toBe(footButton("Done").element);
    press(false);
    expect(document.activeElement).toBe(known().find("select").element);
  });

  test("can be used with the keyboard and a screen reader", async () => {
    await openForm(["values-two"], recorded.abilities);
    await choose(lab);
    const options = { rules: { region: { enabled: false } } };
    expect(await axe(wrapper.element, options)).toHaveNoViolations();
    // In a browser, Enter in a field sends the form. A tick is made with the space bar
    const enter = new KeyboardEvent("keydown", { key: "Enter", cancelable: true, bubbles: true });
    box("values.user", "admin").element.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
  }, 20000);

  test("come with one short line on which value is used", async () => {
    await openForm(["values-two"], recorded.abilities);
    const lines = wrapper.findAll("form > .modal-card-body > p.help").map((line) => line.text());
    expect(lines).toEqual(["A value here always wins. An empty variable runs once for every value the operation knows, from its fact source or found on the way."]);
    expect(wrapper.find("input[aria-label='values.user on macOS, use 1']").attributes("placeholder")).toBe("every known value");
  });

  test("and the list of steps says which variables take every known value, and which only found ones", async () => {
    const list = (id) => {
      wrapper?.unmount();
      wrapper = mount(StepValues, { props: { rows: readSteps([id], recorded.abilities) } });
      return wrapper.findAll(".open").map((line) => line.text());
    };
    expect(list("values-two")).toEqual(["Every known value of values.user, values.place"]);
    expect(list("values-found")).toEqual(["Every known value of values.place", "Every value of values.user found by the agent"]);
    // Read out as two parts
    expect(wrapper.text()).toContain("values.place Every value");
  });

  test("have no line about them when only the agent can find them", async () => {
    await openForm(["values-one"], [{ ...one, requirements: found.requirements }]);
    expect(wrapper.findAll("form > .modal-card-body > p.help")).toHaveLength(0);
    expect(wrapper.find("input[aria-label='values.user on macOS, use 1']").attributes("placeholder")).toBe("found by the agent");
  });
});

// The plugins next to magma in Caldera. Like Caldera, takes a folder for a plugin only when it holds hook.py
const folderOf = (file) => file.split("/")[3];
const plugins = Object.keys(import.meta.glob(["../../../*/hook.py", "!../../hook.py"])).map(folderOf);
// Stockpile holds most abilities and requirements. Without it, magma is not in the plugins folder of Caldera.
const hasStockpile = plugins.some((folder) => folder.endsWith("stockpile"));
const ofPlugins = (files) => Object.entries(files).filter(([file]) => plugins.includes(folderOf(file)));
const abilityFiles = ofPlugins(import.meta.glob("../../../*/data/abilities/**/*.{yml,yaml}", { query: "?raw", import: "default", eager: true }));
const requirementFiles = ofPlugins(import.meta.glob("../../../*/app/requirements/*.py", { query: "?raw", import: "default", eager: true }));

// As data_svc.py of Caldera turns the older form of an ability file into the one of the API
function readAbility({ id, name, platforms, executors, requirements }) {
  return {
    ability_id: id,
    name,
    executors: executors ?? Object.entries(platforms ?? {}).flatMap(([names, commands]) => Object.entries(commands).flatMap(([executorNames, { command }]) => (
      names.split(",").flatMap((platform) => executorNames.split(",").map((executor) => ({ platform, name: executor, command: command ?? null, cleanup: [], parsers: [], payloads: [] })))
    ))),
    requirements: (requirements ?? []).flatMap((requirement) => (
      "relationship_match" in requirement ? [requirement] : Object.entries(requirement).map(([module, relationship_match]) => ({ module, relationship_match }))
    )),
  };
}

const readFile = (text) => parseAllDocuments(text).flatMap((document) => document.toJS() ?? []).map(readAbility);
// Every #{variable} of a command, without the ones that the server fills in and without filters
const ownVariables = /^(server|group|paw|location|exe_name|upstream_dest|payload|origin_link_id|exfil|payload:.*|app\..*)$/;
const variablesOf = (command) => [...(command ?? "").matchAll(/#\{(.*?)\}/gs)].map((match) => match[1].split("[")[0]).filter((name) => !ownVariables.test(name));

const subjects = [...recorded.abilities.map((ability) => ["recorded", ability]), ...abilityFiles.flatMap(([file, text]) => readFile(text).map((ability) => [folderOf(file), ability]))]
  .map(([plugin, ability]) => [`${plugin}: ${ability.name}`, ability])
  .filter(([, { executors }]) => executors.some(({ platform, command }) => systems.includes(platform) && variablesOf(command).length));

const own = (ability) => ability.executors.filter(({ platform }) => systems.includes(platform));
const traitsOf = (ability) => [...new Set(own(ability).flatMap(({ command }) => variablesOf(command)))];

// A requirement that asks who found a value never accepts one that is set in a step. These ask it of other facts:
const exceptions = {
  existential: "asks for any fact of this kind that the agent found",
  universal: "asks for the relations of all facts of this kind that the agent found",
};

const asking = requirementFiles
  .filter(([, source]) => /\bcollected_by\b|\boperation\.chain\b/.test(source))
  .map(([file]) => file.split("/").pop().replace(".py", ""));

// The abilities of the test itself, without the plugins, have this one only
const finders = [...asking, "paw_provenance"].filter((name) => !exceptions[name]);
const mustBeFound = (ability, trait) => ability.requirements.some(({ module, relationship_match }) => (
  finders.includes(module.split(".").pop()) && relationship_match.some(({ source }) => source === trait)
));

test.skipIf(!hasStockpile)("the abilities with variables of the plugins are found", () => {
  const ofStockpile = subjects.filter(([name]) => /^\S*stockpile: /.test(name)).map(([, ability]) => ability);
  expect(ofStockpile.length).toBeGreaterThanOrEqual(63);
  expect(ofStockpile.filter((ability) => traitsOf(ability).some((trait) => mustBeFound(ability, trait))).length).toBeGreaterThanOrEqual(31);
});

// Every combination of the values: { a: ["1", "2"], b: ["3"] } gives [{ a: "1", b: "3" }, { a: "2", b: "3" }]
const pairs = (values) => Object.entries(values).reduce((all, [trait, list]) => all.flatMap((some) => list.map((value) => ({ ...some, [trait]: value }))), [{}]);
const text = (use) => JSON.stringify(Object.entries(use).sort());

// How a step can look when the values are ticked, `typed` has a value for one variable
const emptyUse = ({ ability_id }, step_id) => ({ ability_id, metadata: { step_id, group: "g" } });
const starts = {
  "an empty use": (typed) => [typed.ability_id],
  "two empty uses": (typed) => [emptyUse(typed, "a"), emptyUse(typed, "b")],
  "a typed value": (typed) => [typed],
  "a typed value and an empty use": (typed) => [typed, emptyUse(typed, "b")],
};
// Every way out of the form that keeps the step, read from the form itself
const waysOut = () => ["Add", ...wrapper.findAll(".modal-card-foot button").map((button) => button.text()).filter((label) => label !== "Cancel")];

async function leave(way) {
  if (way === "Add") await addButton().trigger("click");
  const button = footButton(way === "Add" ? "Done" : way);
  await (button.attributes("type") === "submit" ? wrapper.find("form") : button).trigger(button.attributes("type") === "submit" ? "submit" : "click");
  return Object.values(wrapper.emitted()).flat().map(([rows]) => rows).find(Array.isArray);
}

// Two values for each variable, whatever the ability, its systems, the step before and the way out:
// what the server knows never has to be typed, and a ticked variable runs with ticked and typed values only
describe.each(Object.entries(starts))("known values fill every command, from %s", (_, stepsOf) => {
  test.each(subjects)("of %s", async (name, ability) => {
    const traits = traitsOf(ability);
    const filled = traits.filter((trait) => !isFoundOnly(ability, trait));
    const [given, ...others] = filled;
    const facts = traits.flatMap((trait) => withFacts(lab, ["first", "second"], trait).facts);
    const typed = { ability_id: ability.ability_id, metadata: { step_id: "a", group: "g", executor_facts: Object.fromEntries(
      own(ability).filter(({ command }) => variablesOf(command).includes(given)).map(({ platform }) => [platform, [{ trait: given, value: "typed" }]])
    ) } };
    const all = (list) => Object.fromEntries(list.map((trait) => [trait, ["first", "second"]]));
    const expected = [...pairs(all(filled)), ...(stepsOf(typed).includes(typed) ? pairs({ [given]: ["typed"], ...all(others) }) : [])];

    const open = async () => {
      wrapper?.unmount();
      await openForm(stepsOf(typed), [ability], answer([{ ...lab, facts }]));
      const ticks = known().findAll("input[type=checkbox]");
      for (const input of ticks) await input.setValue(true);
      expect(ticks).toHaveLength(2 * filled.length);
    };
    await open();
    if (!filled.length) return;
    if (expected.length > 50) {
      expect(message()).toMatch(/^\d+ uses\. The most is 50 at once\.$/);
      return expect(await leave("Done")).toBeUndefined();
    }

    const ways = waysOut();
    expect(ways.length).toBeGreaterThanOrEqual(3);
    for (const way of ways) {
      if (way !== ways[0]) await open();
      const rows = await leave(way);
      expect(rows.flatMap((row) => Object.keys(skippedSystems(row))), way).toEqual([]);
      const uses = rows.map(({ values }) => Object.assign({}, ...own(ability).flatMap(({ platform, command }) => (
        variablesOf(command).filter((trait) => filled.includes(trait)).map((trait) => ({ [trait]: values[platform]?.[trait] ?? "every known value" }))
      ))));
      expect(uses.map(text).sort(), way).toEqual(expected.map(text).sort());

      const again = toSteps(readSteps(JSON.parse(JSON.stringify(writeSteps(rows))), [ability]));
      expect(again, way).toHaveLength(1);
      expect(again[0].rows.map((row) => row.values)).toEqual(rows.map((row) => row.values));
    }
  });
});

// The page never promises a value that the step does not take
test.each(subjects)("the empty variables are described as they run: %s", async (_, ability) => {
  const [found, any] = [true, false].map((isFound) => traitsOf(ability).filter((trait) => mustBeFound(ability, trait) === isFound));

  await openForm([ability.ability_id], [ability]);
  for (const field of wrapper.findAll(".use-values input")) {
    const trait = field.attributes("aria-label").split(" on ")[0];
    expect(field.attributes("placeholder"), trait).toBe(found.includes(trait) ? "found by the agent" : "every known value");
  }
  expect(wrapper.text().includes("every value the operation knows")).toBe(any.length > 0);

  wrapper.unmount();
  wrapper = mount(StepValues, { props: { rows: readSteps([ability.ability_id], [ability]) } });
  const lines = [any.length && `Every known value of ${any.join(", ")}`, found.length && `Every value of ${found.join(", ")} found by the agent`];
  expect(wrapper.findAll(".open").map((line) => line.text())).toEqual(lines.filter(Boolean));
});

describe.skipIf(!hasStockpile)("a requirement that asks who found a value", () => {
  test("is known to the step form", () => {
    expect(asking.length).toBeGreaterThanOrEqual(4);
    const isKnown = (name) => isFoundOnly({ requirements: [{ module: `plugins.any.app.requirements.${name}`, relationship_match: [{ source: "a" }] }] }, "a");
    expect(asking.filter((name) => !isKnown(name) && !exceptions[name])).toEqual([]);
  });

  test("is an exception only as long as it is there", () => {
    expect(Object.keys(exceptions).filter((name) => !asking.includes(name))).toEqual([]);
  });
});
