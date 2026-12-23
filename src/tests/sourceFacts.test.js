import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { vi } from "vitest";

import objects from "./fixtures/serverObjects.json";
import { useSourceStore } from "../stores/sourceStore";
import FactSourcesView from "../views/FactSourcesView.vue";

// A fact is a trait and a value: "host.user.name" says little without the name. The page of the fact sources shows both,
// also for the two facts of a relationship. The test finds the facts in what the server sends for a source itself.

const isFact = (item) => Boolean(item) && typeof item === "object" && "trait" in item && "value" in item;
function findFacts(data, place = "") {
  if (!data || typeof data !== "object") return [];
  const found = Object.entries(data).flatMap(([name, item]) => findFacts(item, `${place}${Array.isArray(data) ? "" : `.${name}`}`));
  return isFact(data) ? [{ place, fact: data }, ...found] : found;
}
const makeSource = () => {
  const source = structuredClone(objects.source);
  // Each with its own words
  findFacts(source).forEach(({ fact }, index) => Object.assign(fact, { trait: `trait.no${index}.end`, value: `value no${index} end` }));
  return source;
};
// The page has no table for these. An entry has to go when it is no longer needed.
const notShown = [".adjustments"];

let page;
let $api;
async function open(source) {
  const pinia = createPinia();
  setActivePinia(pinia);
  $api = { get: async (url) => ({ data: url.endsWith("/sources") ? [source] : [] }), put: vi.fn(async (url, body) => ({ data: structuredClone(JSON.parse(JSON.stringify(body))) })) };
  page = mount(FactSourcesView, { global: { plugins: [pinia], provide: { $api } } });
  await flushPromises();
  useSourceStore().selectedSource = source;
  await flushPromises();
}
const findTable = () => page.findAll("table").find((table) => /edge/i.test(table.text()));
const readRow = (row) => row.findAll("td").map((cell) => cell.text()).filter(Boolean);
const press = async (icon) => { await findTable().find(`font-awesome-icon-stub[icon="${icon}"]`).element.closest("button").click(); await flushPromises(); };
afterEach(() => page.unmount());

test("every fact of a source is shown with its value", async () => {
  const source = makeSource();
  const facts = findFacts(source);
  // Two facts, two of a relationship and one adjustment
  expect(facts.length).toBeGreaterThanOrEqual(5);
  await open(source);
  const rows = page.findAll("tbody tr").map((row) => row.text());
  const missing = facts.filter(({ fact }) => !rows.some((row) => row.includes(fact.trait) && row.includes(fact.value))).map(({ place }) => place);
  expect([...new Set(missing)]).toEqual(notShown);
});

test("a relationship is shown with its two values, each beside its trait", async () => {
  const source = makeSource();
  await open(source);
  const [{ source: from, edge, target }] = source.relationships;
  expect(readRow(findTable().find("tbody tr"))).toEqual([from.trait, from.value, edge, target.trait, target.value]);
  // One title for each column, also for the one with the buttons
  expect(findTable().findAll("thead th")).toHaveLength(findTable().findAll("tbody tr td").length);
});

// The server sends null for a fact without a value, and an empty trait for a relationship without a target
test("a relationship without values or without a target is shown without filler words", async () => {
  const source = makeSource();
  source.relationships = [
    { source: { trait: "one", value: null }, edge: "is", target: { trait: "two", value: null } },
    { source: { trait: "alone", value: "0" }, edge: "is", target: { trait: "", value: null } },
  ];
  await open(source);
  const [first, second] = findTable().findAll("tbody tr").map((row) => readRow(row).filter((text) => text !== "---"));
  expect([first, second]).toEqual([["one", "is", "two"], ["alone", "0", "is"]]);
});

test("the values stay when another part of a relationship is changed", async () => {
  const source = makeSource();
  const [{ source: from, target }] = structuredClone(source.relationships);
  await open(source);
  await press("fa-pencil-alt");
  await findTable().find('input[placeholder="Relationship edge"]').setValue("another edge");
  await press("fa-save");
  const [[, body]] = $api.put.mock.calls;
  expect(body.relationships[0]).toMatchObject({ source: { trait: from.trait, value: from.value }, edge: "another edge", target: { trait: target.trait, value: target.value } });
});

test("a new relationship can be written although it has no value yet", async () => {
  const source = makeSource();
  source.relationships = [];
  await open(source);
  await page.findAll("button").find((button) => button.text() === "Add Relationship").trigger("click");
  for (const part of ["source", "edge", "target"]) await findTable().find(`input[placeholder="Relationship ${part}"]`).setValue(`new ${part}`);
  await press("fa-save");
  expect(readRow(findTable().find("tbody tr")).filter((text) => text !== "---")).toEqual(["new source", "new edge", "new target"]);
});
