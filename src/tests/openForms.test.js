import { flushPromises } from "@vue/test-utils";
import { getActivePinia } from "pinia";
import { vi } from "vitest";

import { explore, fileOf, isChange, prepare, views } from "./explore";

// While a form is open, it belongs to the person who writes in it: "Cancel" drops what was written, and a page that reads its
// data again leaves it alone. The test finds the pages, their forms and their fields itself.
beforeAll(prepare);

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const FIELDS = "input:not([type=file], [type=radio], :disabled), textarea:not(:disabled), select:not([multiple], :disabled)";
const isSearch = (field) => /search/i.test(`${field.type} ${field.placeholder}`);
const findForms = () => [...document.body.querySelectorAll(".modal.is-active, form")].filter((form) => [...form.querySelectorAll(FIELDS)].some((field) => !isSearch(field)));
async function click(element) {
  // Vue ignores an event on its way up that is not newer than the part
  vi.setSystemTime(Date.now() + 1);
  element.click();
  await flushPromises();
}
async function write(field) {
  vi.setSystemTime(Date.now() + 1);
  if (field.type === "checkbox") return click(field);
  if (field.matches("select")) {
    const other = [...field.options].findIndex(({ disabled, selected }) => !disabled && !selected);
    if (other < 0) return undefined;
    field.selectedIndex = other;
  } else field.value = field.type === "number" ? String(Number(field.value) + 1) : `${field.value} changed`;
  field.dispatchEvent(new Event(field.matches("select") ? "change" : "input", { bubbles: true }));
  return flushPromises();
}
// What the pages know, without what is open, which object is chosen, and what a list was shortened with: that stays on purpose,
// see keptFilters.test.js
const NOT_SAVED = ["coreDisplayStore", "filterStore"];
const readStores = () => JSON.stringify(Object.entries(getActivePinia().state.value).filter(([name]) => !NOT_SAVED.includes(name)), (name, value) => (/^selected\w*ID$/.test(name) ? undefined : value));

// The forms below are older than this test: they write straight into the list of the page. An entry has to go when its form is repaired.
const older = ["AgentDetailsModal", "DetailsModal"];

const cancelled = new Set();
const kept = new Set();
test.each(Object.keys(views))("%s drops what was written into a form on Cancel", async (file) => {
  let sent = [];
  const refuse = (method, url) => {
    if (!isChange(method, url)) return undefined;
    sent.push(`${method} ${url}`);
    return new Error("refused");
  };
  let open = [];
  const onAction = async (repeat) => {
    for (const form of findForms().filter((form) => !open.includes(form))) {
      const [cancel] = [...form.querySelectorAll("button")].filter((button) => /^(cancel|close)$/i.test(button.textContent.trim()));
      if (!cancel) continue;
      const part = nameOf(fileOf(form) ?? file);
      const before = readStores();
      sent = [];
      for (const field of form.querySelectorAll(FIELDS)) if (field.isConnected && !isSearch(field)) await write(field);
      if (!cancel.isConnected) continue;
      await click(cancel);
      cancelled.add(part);
      if (readStores() !== before || sent.length) kept.add(part);
      await repeat();
    }
    open = findForms();
  };
  for (const isFromTheEnd of [false, true]) await explore(views[file], () => {}, undefined, { refuse, onAction, isFromTheEnd });
}, 300000);

test("only the known forms keep something after Cancel", () => {
  expect([...kept].sort()).toEqual(older);
  // As many as today. The window with the filters of an operation is gone: they are above its table now, without "Cancel".
  // Lower it only with a reason.
  expect(cancelled.size).toBeGreaterThanOrEqual(12);
});

// Every word that a person could have typed is another one after the page has read its data again
const WORDS = ["command", "description", "group", "name", "note", "value"];
const change = (path, data) => JSON.parse(JSON.stringify(data), (key, value) => (WORDS.includes(key) && typeof value === "string" ? `${value} new` : value));
const typed = new Set();
test.each(Object.keys(views))("%s leaves a field alone while somebody writes in it", async (file) => {
  const lost = new Set();
  let before = [];
  let buttons = [];
  const findTyped = () => [...document.body.querySelectorAll("input[type=text], input:not([type]), textarea")].filter(({ value }) => value === "text");
  // explore() writes "text" into each empty field before the page reads its data again
  const beforeReadAgain = () => {
    before = findTyped();
    // An editor can still show what the page has dropped. Then the button beside it is off.
    buttons = before.flatMap((field) => [...field.closest(".modal, form, tr")?.querySelectorAll("button:not(:disabled)") ?? []].map((button) => [button, field]));
  };
  const describe = (field) => `${nameOf(fileOf(field) ?? file)}: ${field.id || field.getAttribute("aria-label") || field.placeholder || field.localName}`;
  const onReadAgain = () => {
    before.forEach((field) => {
      typed.add(describe(field));
      if (!field.isConnected || field.value !== "text") lost.add(describe(field));
    });
    buttons.filter(([button]) => button.isConnected && button.disabled).forEach(([, field]) => lost.add(describe(field)));
  };
  await explore(views[file], () => {}, undefined, { later: change, beforeReadAgain, onReadAgain });
  expect([...lost]).toEqual([]);
}, 300000);

test("the fields were found", () => {
  // As many as today. Lower it only with a reason.
  expect(typed.size).toBeGreaterThanOrEqual(22);
});
