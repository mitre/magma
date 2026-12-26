import { flushPromises } from "@vue/test-utils";
import { getActivePinia } from "pinia";
import { vi } from "vitest";

import { explore, fileOf, prepare, views } from "./explore";

// Who has shortened a list, by a word or a choice, finds it like that after a visit to another page. The test finds these
// fields itself: after a change of the field names are gone from the page, and the server was asked for nothing.
beforeAll(prepare);

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// Two of each object. The second one has other words everywhere and less in its lists, so that each field can tell them apart.
// The pages know only some words for these.
const FIXED = ["state", "platform"];
function other(item) {
  return Object.fromEntries(Object.entries(item).map(([key, value]) => {
    if (typeof value === "string") return [key, FIXED.includes(key) ? value : `${value}-2`];
    return [key, Array.isArray(value) ? value.slice(0, 1) : value];
  }));
}
const names = new Set();
function answer(path, data) {
  const all = Array.isArray(data) && isObject(data[0]) ? [...data, other(data[0])] : data;
  JSON.stringify(all, function collect(key, value) {
    // "sh", which the commands of an ability are for, is a part of many words
    if (key === "name" && typeof value === "string" && !("command" in this)) names.add(value);
    return value;
  });
  return all;
}

const FIELDS = "input:not([type=radio], [type=file], :disabled), select:not([multiple], :disabled)";
const isTick = (field) => field.type === "checkbox";
const read = (field) => (isTick(field) ? field.checked : field.value);
// A field that shortens a list can also leave it whole
const hasEmpty = (field) => !field.matches("select") || [...field.options].some(({ disabled, value }) => !disabled && !value);
const EMPTY = { true: false, false: "" };
async function write(field, value) {
  vi.setSystemTime(Date.now() + 1);
  if (isTick(field)) {
    if (field.checked !== value) field.click();
  } else {
    field.value = value;
    ["input", "change"].forEach((name) => field.dispatchEvent(new Event(name, { bubbles: true })));
  }
  await flushPromises();
}
const choicesOf = (field) => {
  if (isTick(field)) return [!field.checked];
  if (!field.matches("select")) return ["no name has this"];
  return [...field.options].filter(({ disabled, selected }) => !disabled && !selected).map(({ value }) => value);
};
// The window or the page, the place in it and the value of a tick tell a field from the others
function describe(field, file) {
  const window = field.closest(".modal");
  const part = nameOf((window && fileOf(window)) ?? file);
  const fields = [...(window ?? document.body).querySelectorAll("input, select")].filter((other) => other.closest(".modal") === window);
  return `${part}: ${field.placeholder || field.closest(".field, ul")?.querySelector("label")?.textContent.trim() || field.id || field.localName} (${isTick(field) ? field.value : fields.indexOf(field)})`;
}
// How often a name is on the page. A choice in a list is not one.
function countNames() {
  const copy = document.body.cloneNode(true);
  copy.querySelectorAll("option").forEach((option) => option.remove());
  return [...names].reduce((count, name) => count + copy.textContent.split(name).length - 1, 0);
}

// A window asks for its list when it opens
const hasNames = (window) => !window || window.matches(".is-active") || [...names].some((name) => window.textContent.includes(name));
const TRIES = 3;
const kept = new Set();
const lost = new Set();
// The frame around the pages is always there
const pages = Object.keys(views).filter((file) => views[file] !== views["../App.vue"]);
test.each(pages)("%s keeps what a list was shortened with", async (file) => {
  const found = new Map();
  let sent = 0;
  const refuse = (method) => {
    sent += 1;
    return method === "GET" ? undefined : new Error("refused");
  };
  // By field: how often it was tried. Another field of its window can keep the list empty at first.
  const tries = {};
  await explore(views[file], async () => {
    const seen = new Set();
    // A field can be made anew when another one changes
    const findFields = () => [...document.body.querySelectorAll(FIELDS)].filter(hasEmpty).map((field) => [describe(field, file), field]);
    const findNext = () => findFields().find(([name, field]) => hasNames(field.closest(".modal")) && !seen.has(name) && !found.has(name) && (tries[name] ?? 0) < TRIES && (field.matches("select") || !read(field)));
    let next = findNext();
    // explore() has chosen something in every list
    if (next) for (const [, field] of findFields()) if (field.matches("select") && field.isConnected) await write(field, "");
    for (; next; next = findNext()) {
      const [name, field] = next;
      seen.add(name);
      tries[name] = (tries[name] ?? 0) + 1;
      const count = countNames();
      const alreadySent = sent;
      for (const value of choicesOf(field)) {
        await write(field, value);
        if (sent > alreadySent || !field.isConnected) break;
        if (countNames() < count) {
          found.set(name, { value: read(field), state: JSON.stringify(getActivePinia().state.value) });
          break;
        }
      }
      const again = findFields().find(([other]) => other === name)?.[1];
      if (again) await write(again, EMPTY[isTick(again)]);
    }
  }, undefined, { answer, refuse });
  // The person has left the page with this field filled and comes back
  for (const [name, { value, state }] of found) {
    let now;
    await explore(views[file], () => {
      const field = [...document.body.querySelectorAll(FIELDS)].find((field) => describe(field, file) === name);
      now = field && read(field);
    }, undefined, { answer, state: JSON.parse(state), isOnlyOpened: true });
    (now === value ? kept : lost).add(name);
  }
}, 300000);

test("every one of them stays", () => {
  expect([...lost].sort()).toEqual([]);
  // As many as today. Lower it only with a reason.
  // The bar above the commands of an operation has a test of its own: filterBarKept.test.js
  expect(kept.size).toBeGreaterThanOrEqual(13);
});
