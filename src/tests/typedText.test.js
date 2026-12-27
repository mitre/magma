import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";

import { explore, fileOf, isChange, prepare, views } from "./explore";

// Escape closes a window, and the key is pressed quickly. What a person has written there is still there afterwards: the window
// keeps it until the next time, or it asks first. The test finds the pages, their windows and the fields itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

// What changes a field. An editor for commands also changes its text by keys that write nothing in other fields.
const write = (field, value) => {
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
};
const pressTab = (field) => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", keyCode: 9, bubbles: true, cancelable: true }));
const isEditor = (field) => field.matches(".prism-editor__textarea");
const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const refuse = (method, url) => (isChange(method, url) ? new Error("refused") : undefined);
const findWindows = () => [...document.body.querySelectorAll(".modal.is-active")];
const FIELDS = "input:not([type=radio], [type=checkbox], [type=file], :disabled, [readonly]), textarea:not(:disabled, [readonly])";
const VALUES = { number: "61", date: "2026-12-24", time: "11:11", "datetime-local": "2026-12-24T11:11" };
// A search is no work that could get lost, and its text would hide the rest of the window from this test
const findFields = (window) => [...window.querySelectorAll(FIELDS)].filter(({ placeholder }) => !/search|find/i.test(placeholder));
const read = (window) => findFields(window).map(({ value }) => value);
async function pressEscape() {
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await flushPromises();
}
const click = async (button) => { vi.setSystemTime(Date.now() + 1); button.click(); await flushPromises(); };
const findQuestion = () => document.body.querySelector("[role=alertdialog]");

const isOpen = (window) => findWindows().includes(window);
// Other windows can lie above it
async function leave(window) {
  for (let count = 0; count < 5 && isOpen(window) && !findQuestion(); count += 1) await pressEscape();
}

const asking = new Set();
const keeping = new Set();
const keys = new Set();
test.each(Object.keys(views))("Escape loses nothing that was written in a window of %s", async (file) => {
  const lost = new Set();
  const known = new Set();
  // What opens each window
  const openers = new Map();
  let open = [];
  async function tryFields(window, part) {
    // One field at a time, because the next one can be the search of a list
    const tries = findFields(window).flatMap((field, index) => [[index, write], ...(isEditor(field) ? [[index, pressTab]] : [])]);
    for (const [index, change] of tries) {
      const field = findFields(window)[index];
      // The next step of a window can have another field at the same place
      const name = `${part}: ${index} ${field?.className} ${change.name}`;
      const value = VALUES[field?.type] ?? "written";
      if (!field || (change === write && field.value === value) || known.has(name)) continue;
      known.add(name);
      const before = field.value;
      change(field, value);
      await flushPromises();
      if (field.value === before) lost.add(`${name} changes nothing`);
      if (change === pressTab) keys.add(part);
      const texts = JSON.stringify(read(window));
      await leave(window);
      const isAsked = Boolean(findQuestion());
      if (isAsked) {
        asking.add(part);
        // Escape again, and the first button, go back to the window with everything in it
        await pressEscape();
        if (findQuestion() || !isOpen(window) || JSON.stringify(read(window)) !== texts) lost.add(`${name}, after the question`);
        await pressEscape();
        await click(findQuestion().querySelector(".is-danger"));
        if (isOpen(window)) lost.add(`${name} stays open`);
      }
      await openers.get(part)();
      const again = findWindows().find((other) => other === window || !open.includes(other));
      if (!isAsked && again && JSON.stringify(read(again)) === texts) keeping.add(part);
      else if (!isAsked) lost.add(name);
      if (!again) return;
      window = again;
    }
  }
  const onAction = async (press, element) => {
    for (const window of findWindows()) {
      const isNew = !open.includes(window);
      const part = nameOf(fileOf(window) ?? file);
      if (isNew) openers.set(part, press);
      if (isNew || window.contains(element)) await tryFields(window, part);
    }
    open = findWindows();
  };
  await explore(views[file], () => {}, undefined, { refuse, onAction });
  expect([...lost]).toEqual([]);
}, 300000);

test("the windows with fields were found", () => {
  // As many as today. Lower it only with a reason.
  expect(asking.size).toBeGreaterThanOrEqual(6);
  expect(keeping.size).toBeGreaterThanOrEqual(1);
  expect(keys.size).toBeGreaterThanOrEqual(2);
});
