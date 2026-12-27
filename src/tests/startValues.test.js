import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { vi } from "vitest";

import { explore, isObject, prepare, views } from "./explore";
import { useSourceStore } from "../stores/sourceStore";
import FactSourcesView from "../views/FactSourcesView.vue";

// Somebody adds a fact, a rule or a relationship and leaves a field alone. Then the server decides what is in it: a page that
// sends a start value of its own can send one that means something else. A fact with score 0, for example, is never used.
beforeAll(prepare);

const FIELDS = "input:not([type]), input[type=text], input[type=number], textarea";
const isMade = (item) => isObject(item) && ("trait" in item || ("source" in item && "edge" in item));
function findMade(data) {
  if (!data || typeof data !== "object") return [];
  return [...(isMade(data) ? [data] : []), ...Object.values(data).flatMap(findMade)];
}
// What a page has to send also when nobody has written it, and with what. The server refuses a fact without a trait and a rule
// without an action, and the edge of a relationship is empty on the page as it is in the answers of the server. Without a value
// the server would write "None" into a command. A requirement needs its source.
const SENT_ANYWAY = { trait: "", value: "", action: "ALLOW", edge: "", source: "" };

const made = new Set();
const own = new Set();
test.each(Object.keys(views))("%s leaves what nobody has written to the server", async (file) => {
  const view = file.match(/(\w+)\.vue$/)[1];
  // The objects of the server as "name value"
  const known = new Set();
  const answer = (path, data) => {
    findMade(data).forEach((item) => Object.entries(item).forEach(([name, value]) => known.add(`${name} ${JSON.stringify(value)}`)));
    return data;
  };
  // Each number is written once, and in no answer
  let last = 700000;
  // Whether the switch for the action of a rule was clicked
  let isSwitched = false;
  const isWritten = (value) => Number(value) > 700000 && Number(value) <= last;
  const refuse = (method, url, body) => {
    if (method === "GET") return undefined;
    const sent = JSON.parse(JSON.stringify(body ?? {}));
    findMade(sent).forEach((item) => {
      if (Object.values(item).some(isWritten)) made.add(`${view} ${"action" in item ? "rule" : "trait" in item ? "fact" : "relationship"}`);
      Object.entries(item).forEach(([name, value]) => {
        if (known.has(`${name} ${JSON.stringify(value)}`) || isWritten(value) || isObject(value)) return;
        if (name === "action" && isSwitched) return;
        // A fact of the list waits until it has a value
        if (name === "score" && value === 0 && !item.value && sent.facts?.includes(item)) return;
        if (SENT_ANYWAY[name] !== value) own.add(`${view} ${name} ${JSON.stringify(value)}`);
      });
    });
    // Any other change gets the answer that its page needs to go on
    return findMade(sent).length ? { status: 200, data: { ...sent, id: sent.id || "new" } } : undefined;
  };

  const seen = new WeakSet();
  const findNew = () => [...document.body.querySelectorAll(FIELDS)].filter((field) => !field.disabled && !/search/i.test(field.placeholder) && !seen.has(field));
  // The last blue button of the row or window that the field is in
  const findSave = (field) => [...(field.closest("tr, .modal")?.querySelectorAll("button.is-primary") ?? [])].filter((button) => !button.disabled).at(-1);
  // Writes into the new fields that are empty, except one, and saves
  const onAction = async (again, element) => {
    isSwitched ||= element.type === "checkbox";
    for (let left = -1; ; left += 1) {
      const fields = findNew();
      const empty = fields.filter(({ value }) => !value);
      fields.forEach((field) => seen.add(field));
      if (!fields.length || left >= empty.length) return;
      for (const field of empty.filter((_, index) => index !== left)) {
        field.value = String((last += 1));
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
      await flushPromises();
      for (const save of new Set(fields.map(findSave))) {
        if (!save?.isConnected) continue;
        vi.setSystemTime(Date.now() + 1);
        save.click();
        await flushPromises();
      }
      await again();
    }
  };
  for (const isFromTheEnd of [false, true]) await explore(views[file], () => {}, undefined, { answer, refuse, onAction, isFromTheEnd });
}, 300000);

// The window for potential links also sends each chosen value as a fact, with the length of its name as the trait. The server
// does not read these facts: it takes the values from the command. The entries have to go when the window no longer sends them.
const notRead = ['OperationsView trait "9"', 'OperationsView value "1"'];

test("no page sends a value of its own", () => {
  expect([...own].sort()).toEqual(notRead);
  // As many as today. Lower it only with a reason.
  expect([...made].sort()).toEqual(expect.arrayContaining(["FactSourcesView fact", "FactSourcesView relationship", "FactSourcesView rule"]));
});

// A server with values of its own that no page can know. It answers with numbers and adds fields, like the real one
const OWN_SCORE = 7;
const OWN_MATCH = "all of them";
const fill = (source) => ({
  ...source,
  facts: source.facts.map((fact) => ({ ...fact, origin_type: "IMPORTED", score: Number(fact.score ?? OWN_SCORE) })),
  rules: source.rules.map((rule) => ({ match: OWN_MATCH, ...rule })),
});
const ability = { ability_id: "a-1", name: "Ability", tactic: "discovery", technique_id: "T1", technique_name: "x", executors: [{ name: "sh", platform: "linux", command: "echo #{one} #{two}" }] };

describe("the page of the fact sources", () => {
  let page;
  let $api;
  const sent = () => JSON.parse($api.put.mock.lastCall.at(-1));
  const table = (index) => page.findAll("table").at(index);
  const rows = (index = 0) => table(index).findAll("tbody tr").map((row) => row.findAll("td").map((cell) => cell.find("input").exists() ? `[${cell.find("input").element.value}]` : cell.find("span").text()).slice(0, 3));
  const field = (name) => page.find(`input[placeholder="${name}"]`);
  async function press(label) {
    await page.findAll("button").find((button) => button.text() === label).trigger("click");
    await flushPromises();
  }
  async function pressIcon(icon, row = 0, index = 0) {
    await table(index).findAll("tbody tr").at(row).find(`font-awesome-icon-stub[icon="${icon}"]`).element.closest("button").click();
    await flushPromises();
  }
  const edit = (row) => pressIcon("fa-pencil-alt", row);
  const save = (row) => pressIcon("fa-save", row);

  async function open(facts = [], rules = []) {
    const source = { id: "s-1", name: "Mine", facts, rules, relationships: [], adjustments: [] };
    const pinia = createPinia();
    setActivePinia(pinia);
    $api = {
      get: async (url) => ({ data: url.endsWith("/sources") ? [structuredClone(source)] : [] }),
      put: vi.fn(async (url, body, text) => ({ data: fill(JSON.parse(text)) })),
      post: vi.fn(async (url, body) => ({ data: { ...fill(JSON.parse(JSON.stringify(body))), id: "s-2" } })),
    };
    // What is sent, as it is at that moment
    const { put } = $api;
    page = mount(FactSourcesView, {
      global: { plugins: [pinia], provide: { $api: { ...$api, put: (url, body) => put(url, body, JSON.stringify(body)) } }, stubs: { "font-awesome-icon": true, AbilitySelection: true, AddAbilitiesFromAdversaryModal: true } },
    });
    await flushPromises();
    useSourceStore().selectSource(source);
    await flushPromises();
  }
  afterEach(() => page.unmount());

  // From now on the answers wait for giveAnswers(). A refused one is `false`
  let giveAnswers;
  function holdAnswers() {
    const answers = [];
    $api.put.mockImplementation((url, body, text) => new Promise((resolve, reject) => {
      answers.push((isMade) => (isMade ? resolve({ data: fill(JSON.parse(text)) }) : reject(new Error("refused"))));
    }));
    giveAnswers = async (...made) => {
      for (const isMade of made) {
        answers.shift()(isMade);
        await flushPromises();
      }
    };
  }

  test("a new fact gets the score of the server and shows it", async () => {
    await open();
    await press("Add Fact");
    expect(rows()).toEqual([["[]", "[]", "[]"]]);
    await field("Fact trait").setValue("host.user.name");
    await field("Fact value").setValue("admin");
    await save(0);
    expect(sent().facts).toEqual([{ trait: "host.user.name", value: "admin" }]);
    expect(rows()).toEqual([["host.user.name", "admin", "7"]]);
    expect(useSourceStore().hasUnsavedChanges).toBe(false);
  });

  test("a score that somebody has written stays, also 0", async () => {
    await open();
    for (const [row, score] of ["0", "5"].entries()) {
      await press("Add Fact");
      await field("Fact score").setValue(score);
      await field("Fact trait").setValue("t");
      await field("Fact value").setValue("v");
      await save(row);
      expect(sent().facts.at(-1).score).toBe(score);
    }
    // Neither another value nor an empty field on the way changes it
    await edit(0);
    await field("Fact value").setValue("");
    await field("Fact value").setValue("other");
    await save(0);
    expect(rows()).toEqual([["t", "other", "0"], ["t", "v", "5"]]);
    // An empty score is no score, as in a new row
    await edit(1);
    await field("Fact score").setValue(" ");
    await save(1);
    expect(sent().facts[1]).not.toHaveProperty("score");
    expect(rows()[1]).toEqual(["t", "v", "7"]);
  });

  test.each([["an ability", "AbilitySelection", ability], ["an adversary", "AddAbilitiesFromAdversaryModal", [ability]]])("the facts from %s are not used before they have a value", async (_, part, chosen) => {
    await open();
    await page.findComponent({ name: part }).vm.$emit("select", chosen);
    await flushPromises();
    expect(sent().facts).toEqual([{ trait: "one", value: "", score: 0 }, { trait: "two", value: "", score: 0 }]);
    // Later, with what the server has kept
    await edit(0);
    await field("Fact value").setValue("first");
    expect(field("Fact score").element.value).toBe("");
    await save(0);
    expect(rows()).toEqual([["one", "first", "7"], ["two", "---", "0"]]);
    await edit(1);
    await field("Fact score").setValue("0");
    await field("Fact value").setValue("second");
    await save(1);
    expect(rows()).toEqual([["one", "first", "7"], ["two", "second", "0"]]);
  });

  test("a new fact without a value waits, also in a copy of the source", async () => {
    await open();
    await press("Add Fact");
    await field("Fact trait").setValue("later");
    await press("Duplicate Source");
    expect($api.post.mock.lastCall[1].facts).toEqual([{ trait: "later", value: "", score: 0 }]);
  });

  test("a score that was written before the value stays when the source is saved", async () => {
    await open();
    await press("Add Fact");
    await field("Fact trait").setValue("later");
    await field("Fact score").setValue("5");
    await press("Add Rule");
    await field("Rule trait").setValue("later");
    await field("Rule match").setValue("x");
    await pressIcon("fa-save", 0, 1);
    expect(sent().facts).toEqual([{ trait: "later", value: "", score: "5" }]);
    await field("Fact value").setValue("v");
    await save(0);
    expect(rows()).toEqual([["later", "v", "5"]]);
  });

  test("an open rule stays open and shows what the server has added", async () => {
    await open([{ trait: "t", value: "v", score: 1 }]);
    await press("Add Rule");
    await field("Rule trait").setValue("t");
    await edit(0);
    await save(0);
    expect(sent().rules).toEqual([{ trait: "t", action: "ALLOW" }]);
    expect(field("Rule match").element.value).toBe(OWN_MATCH);
  });

  // Three ways to an empty score field. The rule is saved while the row of the fact is still open and has no value
  test.each([
    ["without a value", ["Fact score", "5"], ["Fact score", ""]],
    ["before the value was taken out", ["Fact value", "v"], ["Fact score", "5"], ["Fact score", ""], ["Fact value", ""]],
    ["after the value was taken out", ["Fact value", "v"], ["Fact score", "5"], ["Fact value", ""], ["Fact score", ""]],
  ])("a score that was taken out %s is no score, also after a rule was saved", async (_, ...steps) => {
    await open();
    await press("Add Fact");
    await field("Fact trait").setValue("t");
    for (const [name, text] of steps) await field(name).setValue(text);
    await press("Add Rule");
    await field("Rule trait").setValue("t");
    await field("Rule match").setValue("x");
    await pressIcon("fa-save", 0, 1);
    expect(sent().facts).toEqual([{ trait: "t", value: "", score: 0 }]);
    await field("Fact value").setValue("later");
    await save(0);
    expect(rows()).toEqual([["t", "later", "7"]]);
  });

  test.each([["in order", 0], ["the last one first", -1]])("two saves whose answers come later, %s, leave the page as the server has it", async (_, at) => {
    await open([{ trait: "t", value: "v", score: 1 }]);
    const answers = [];
    $api.put.mockImplementation((url, body, text) => new Promise((resolve) => { answers.push(() => resolve({ data: fill(JSON.parse(text)) })); }));
    await press("Add Fact");
    await field("Fact trait").setValue("new");
    await field("Fact value").setValue("mine");
    await press("Add Rule");
    await field("Rule trait").setValue("new");
    await field("Rule match").setValue("x");
    await save(1);
    await pressIcon("fa-save", 0, 1);
    expect(answers).toHaveLength(2);
    while (answers.length) {
      answers.splice(at, 1)[0]();
      await flushPromises();
    }
    expect(useSourceStore().hasUnsavedChanges).toBe(false);
    // Somebody else adds a fact. The page shows it, and the next save from here keeps it
    const theirs = fill({ ...JSON.parse($api.put.mock.lastCall.at(-1)) });
    theirs.facts.push({ trait: "theirs", value: "1", score: 1 });
    useSourceStore().sources = [theirs];
    await flushPromises();
    expect(rows()).toEqual([["t", "v", "1"], ["new", "mine", "7"], ["theirs", "1", "1"]]);
    await edit(0);
    await save(0);
    expect(sent().facts.map(({ trait }) => trait)).toEqual(["t", "new", "theirs"]);
  });

  test("a score 0 that was written before the value stays when another row is opened in between", async () => {
    await open([{ trait: "t", value: "v", score: 1 }]);
    await press("Add Fact");
    await field("Fact trait").setValue("new");
    await field("Fact score").setValue("0");
    await edit(0);
    await edit(1);
    await field("Fact value").setValue("later");
    await save(1);
    expect(rows()).toEqual([["t", "v", "1"], ["new", "later", "0"]]);
  });

  // The same for every field of every table. The test finds them itself
  test("a 0 in any field of a new row is sent, also when another row was open before the other fields were filled", async () => {
    const lost = [];
    let count = 0;
    const fields = (index) => table(index).findAll("input:not([type=checkbox])");
    const add = async (index) => {
      (table(index).element.closest(".table-container") ?? table(index).element).previousElementSibling.querySelector("button").click();
      await flushPromises();
    };
    for (let index = 0, tables = 1; index < tables; index += 1) {
      for (let at = 0, all = 1; at < all; at += 1) {
        await open();
        tables = page.findAll("table").length;
        await add(index);
        all = fields(index).length;
        const name = fields(index)[at].attributes("placeholder");
        await fields(index)[at].setValue("0");
        await add(index);
        await pressIcon("fa-pencil-alt", 0, index);
        for (const [other, input] of fields(index).entries()) if (other !== at) await input.setValue("5");
        await pressIcon("fa-save", 0, index);
        if (!$api.put.mock.lastCall?.at(-1).includes(':"0"')) lost.push(name);
        count += 1;
        page.unmount();
      }
    }
    await open();
    expect(lost).toEqual([]);
    // As many as today. Lower it only with a reason.
    expect(count).toBeGreaterThanOrEqual(8);
  });

  test("a value that is put back before the answer stays, on the page and on the server", async () => {
    await open([{ trait: "t", value: "old", score: 1 }]);
    holdAnswers();
    await edit(0);
    await field("Fact value").setValue("wrong");
    await save(0);
    await edit(0);
    await field("Fact value").setValue("old");
    await giveAnswers(true);
    expect(rows()).toEqual([["[t]", "[old]", "[1]"]]);
    await save(0);
    await giveAnswers(true);
    expect(sent().facts[0].value).toBe("old");
    expect(rows()).toEqual([["t", "old", "1"]]);
  });

  test("a rule that is put back to DENY before the answer stays DENY", async () => {
    await open([], [{ trait: "t", action: "DENY", match: "x" }]);
    holdAnswers();
    const change = async () => {
      await pressIcon("fa-pencil-alt", 0, 1);
      await page.find("#ruleAction").trigger("change");
    };
    await change();
    await pressIcon("fa-save", 0, 1);
    expect(sent().rules[0].action).toBe("ALLOW");
    await change();
    await giveAnswers(true);
    await pressIcon("fa-save", 0, 1);
    await giveAnswers(true);
    expect(sent().rules[0].action).toBe("DENY");
    expect(rows(1)).toEqual([["t", "DENY", "x"]]);
  });

  test("a fact that is deleted before the answer to its save stays deleted", async () => {
    await open([{ trait: "t", value: "v", score: 1 }]);
    holdAnswers();
    await press("Add Fact");
    await field("Fact trait").setValue("new");
    await field("Fact value").setValue("mine");
    await save(1);
    await pressIcon("fa-trash", 1);
    await giveAnswers(true);
    await edit(0);
    await field("Fact value").setValue("other");
    await giveAnswers(true);
    await save(0);
    await giveAnswers(true);
    expect(sent().facts.map(({ trait, value }) => [trait, value])).toEqual([["t", "other"]]);
    expect(rows()).toEqual([["t", "other", "1"]]);
  });

  test("a value that is put back is still there after another source was open", async () => {
    await open([{ trait: "t", value: "old", score: 1 }]);
    holdAnswers();
    await edit(0);
    await field("Fact value").setValue("wrong");
    await save(0);
    await edit(0);
    await field("Fact value").setValue("old");
    const store = useSourceStore();
    store.selectSource({ ...fill({ facts: [], rules: [] }), id: "s-2", name: "Other", relationships: [] });
    await giveAnswers(true);
    store.selectSource(store.sources[0]);
    await flushPromises();
    expect(rows()).toEqual([["t", "old", "1"]]);
    expect(store.hasUnsavedChanges).toBe(true);
  });

  test("a source that was left while its save was on its way has the score of the server later", async () => {
    await open();
    holdAnswers();
    await press("Add Fact");
    await field("Fact trait").setValue("t");
    await field("Fact value").setValue("v");
    await save(0);
    const store = useSourceStore();
    store.selectSource({ ...fill({ facts: [], rules: [] }), id: "s-2", name: "Other", relationships: [] });
    await giveAnswers(true);
    store.selectSource(store.sources[0]);
    await flushPromises();
    expect(rows()).toEqual([["t", "v", "7"]]);
  });

  // Somebody saves a row without a change. While the answer is on its way, the list brings what somebody else has saved
  test.each([["made", true, "v"], ["refused", false, "theirs"]])("after a save that is %s the page shows what the server has", async (_, isMade, value) => {
    await open([{ trait: "t", value: "v", score: 1 }]);
    holdAnswers();
    await edit(0);
    await save(0);
    const store = useSourceStore();
    store.sources = [{ ...store.sources[0], facts: [{ trait: "t", value: "theirs", score: 1 }] }];
    await flushPromises();
    await giveAnswers(isMade);
    expect(rows()).toEqual([["t", value, "1"]]);
    expect(store.hasUnsavedChanges).toBe(false);
  });

  test("what is written after a save is not in the list before it is saved", async () => {
    await open([{ trait: "t", value: "v", score: 1 }]);
    await edit(0);
    await save(0);
    await edit(0);
    await field("Fact value").setValue("later");
    expect(useSourceStore().sources[0].facts).toMatchObject([{ trait: "t", value: "v", score: 1 }]);
  });

  test("what somebody writes while the answer is on its way stays", async () => {
    await open([{ trait: "t", value: "v", score: 1 }]);
    let answer;
    $api.put.mockImplementationOnce((url, body, text) => new Promise((resolve) => { answer = () => resolve({ data: fill(JSON.parse(text)) }); }));
    await edit(0);
    await save(0);
    await press("Add Fact");
    await field("Fact trait").setValue("new");
    answer();
    await flushPromises();
    expect(rows().at(-1)).toEqual(["[new]", "[]", "[]"]);
  });
});
