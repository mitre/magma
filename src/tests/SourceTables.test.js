import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import FactTable from "../components/sources/FactTable.vue";
import RuleTable from "../components/sources/RuleTable.vue";
import { useSourceStore } from "../stores/sourceStore";

// Not used here, and the code editor in them imports css, which jest can not read.
jest.mock("../components/abilities/AbilitySelection.vue", () => ({}));
jest.mock(
  "../components/adversaries/AddAbilitiesFromAdversaryModal.vue",
  () => ({}),
);

const fact = (trait, value) => ({ trait, value, score: 1 });
const rule = (trait, action, match) => ({ trait, action, match });

let api;
let store;
let wrapper;

function mountTable(component, source) {
  // Copy the body when it is sent, as later edits change the same objects.
  api = {
    put: jest.fn((url, body) =>
      Promise.resolve({ data: JSON.parse(JSON.stringify(body)) }),
    ),
  };
  const pinia = createPinia();
  setActivePinia(pinia);
  store = useSourceStore();
  store.selectedSource = { id: "source", facts: [], rules: [], ...source };
  wrapper = mount(component, {
    attachTo: document.body,
    global: {
      plugins: [pinia],
      provide: { $api: api },
      directives: { tooltip: {} },
      stubs: {
        "font-awesome-icon": true,
        AbilitySelection: true,
        AddAbilitiesFromAdversaryModal: true,
      },
    },
  });
}

afterEach(() => wrapper.unmount());

// The text of every group: its trait, then the cells of each row below it.
const shownGroups = () =>
  wrapper.findAll("tbody").map((group) => [
    group.find("th").text(),
    ...group
      .findAll("tr")
      .slice(1)
      .map((row) =>
        row
          .findAll("td")
          .slice(1, 3)
          .map((cell) => cell.text())
          .join(" "),
      ),
  ]);

const group = (trait) =>
  wrapper.findAll("tbody").find((body) => body.find("th").text() === trait);
const row = (trait, index) => group(trait).findAll("tr")[index + 1];
const addTo = (trait) => group(trait).find("button").trigger("click");
const input = (name) => wrapper.find(`input[placeholder="${name}"]`);
const edit = (trait, index) =>
  row(trait, index).findAll("button")[0].trigger("click");
const remove = (trait, index) =>
  row(trait, index).find("button.is-danger").trigger("click");

async function save() {
  await wrapper.find("button.is-primary").trigger("click");
  await flushPromises();
}

async function sentSource() {
  await flushPromises();
  expect(api.put).toHaveBeenCalledTimes(1);
  return (await api.put.mock.results[0].value).data;
}

describe("FactTable", () => {
  beforeEach(() =>
    mountTable(FactTable, {
      facts: [fact("user", "zain"), fact("ext", "wav"), fact("user", "root")],
    }),
  );

  test("shows each trait once with its values below it", () => {
    expect(shownGroups()).toEqual([
      ["user", "zain 1", "root 1"],
      ["ext", "wav 1"],
    ]);
  });

  test("sends a value added to an existing trait", async () => {
    await addTo("user");
    expect(input("Fact trait").element.value).toBe("user");
    await input("Fact value").setValue("admin");
    await save();

    expect((await sentSource()).facts).toEqual([
      fact("user", "zain"),
      fact("ext", "wav"),
      fact("user", "root"),
      { trait: "user", value: "admin", score: 0 },
    ]);
    expect(shownGroups()[0]).toEqual(["user", "zain 1", "root 1", "admin 0"]);
  });

  test("sends a fact added with a new trait", async () => {
    await wrapper.find("button").trigger("click");
    await input("Fact trait").setValue("domain");
    await input("Fact value").setValue("example.org");
    await save();

    expect((await sentSource()).facts[3]).toEqual({
      trait: "domain",
      value: "example.org",
      score: 0,
    });
    expect(shownGroups()[2]).toEqual(["domain", "example.org 0"]);
  });

  test("sends an edited value and score", async () => {
    await edit("user", 1);
    await input("Fact value").setValue("admin");
    await input("Fact score").setValue("5");
    await save();

    expect((await sentSource()).facts).toEqual([
      fact("user", "zain"),
      fact("ext", "wav"),
      { trait: "user", value: "admin", score: "5" },
    ]);
  });

  test("deletes only the chosen value", async () => {
    await remove("user", 1);

    expect((await sentSource()).facts).toEqual([
      fact("user", "zain"),
      fact("ext", "wav"),
    ]);
  });

  test("keeps the row in place while its trait is typed, and regroups it on save", async () => {
    await edit("user", 0);
    const traitInput = input("Fact trait");
    traitInput.element.focus();
    for (const typed of ["", "e", "ext", "ext2", "ext"]) {
      await traitInput.setValue(typed);
      expect(document.activeElement).toBe(traitInput.element);
      expect(row("user", 0).element.contains(traitInput.element)).toBe(true);
    }
    await save();

    expect((await sentSource()).facts[0]).toEqual(fact("ext", "zain"));
    expect(shownGroups()).toEqual([
      ["ext", "zain 1", "wav 1"],
      ["user", "root 1"],
    ]);
  });

  test("shows facts without a trait, and does not offer to add a value to them", async () => {
    store.selectedSource.facts.push(fact("", "lost"));
    await flushPromises();

    expect(shownGroups()[2]).toEqual(["---", "lost 1"]);
    expect(group("---").find("tr").find("button").exists()).toBe(false);
  });

  test("does not open a row of another source for editing", async () => {
    await edit("user", 0);
    store.selectedSource = { id: "other", facts: [fact("host", "pc")] };
    await flushPromises();

    expect(shownGroups()).toEqual([["host", "pc 1"]]);
    expect(input("Fact trait").exists()).toBe(false);
  });
});

describe("RuleTable", () => {
  beforeEach(() =>
    mountTable(RuleTable, {
      rules: [
        rule("user", "DENY", ".*"),
        rule("ext", "ALLOW", "wav"),
        rule("user", "ALLOW", "zain"),
      ],
    }),
  );

  test("shows each trait once with its rules below it, in their order", () => {
    expect(shownGroups()).toEqual([
      ["user", "DENY .*", "ALLOW zain"],
      ["ext", "ALLOW wav"],
    ]);
  });

  test("sends a rule added to an existing trait", async () => {
    await addTo("user");
    await input("Rule match").setValue("root");
    await wrapper.find("#ruleAction").trigger("change");
    await save();

    expect((await sentSource()).rules).toEqual([
      rule("user", "DENY", ".*"),
      rule("ext", "ALLOW", "wav"),
      rule("user", "ALLOW", "zain"),
      rule("user", "DENY", "root"),
    ]);
  });

  test("sends an edited rule", async () => {
    await edit("user", 1);
    await input("Rule match").setValue("root");
    await save();

    expect((await sentSource()).rules[2]).toEqual(
      rule("user", "ALLOW", "root"),
    );
  });

  test("deletes only the chosen rule", async () => {
    await remove("user", 1);

    expect((await sentSource()).rules).toEqual([
      rule("user", "DENY", ".*"),
      rule("ext", "ALLOW", "wav"),
    ]);
  });
});
