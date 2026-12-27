import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";

import { explore, fileOf, isChange, prepare, views } from "./explore";

// Escape closes a window, and the key is pressed quickly. What a person has written there is still there afterwards: the window
// keeps it until the next time, or it asks first. The test finds the pages, their windows and the fields itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const refuse = (method, url) => (isChange(method, url) ? new Error("refused") : undefined);
const findWindows = () => [...document.body.querySelectorAll(".modal.is-active")];
const FIELDS = "input:not([type=radio], [type=checkbox], [type=file], :disabled, [readonly]), textarea:not(:disabled, [readonly])";
const VALUES = { number: "61", date: "2026-12-24", time: "11:11", "datetime-local": "2026-12-24T11:11" };
const findFields = (window) => [...window.querySelectorAll(FIELDS)];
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
test.each(Object.keys(views))("Escape loses nothing that was written in a window of %s", async (file) => {
  const lost = new Set();
  const known = new Set();
  // What opens each window
  const openers = new Map();
  let open = [];
  async function tryFields(window, part) {
    // One field at a time, because the next one can be the search of a list
    for (const index of findFields(window).keys()) {
      const field = findFields(window)[index];
      const name = `${part}: ${index}`;
      const value = VALUES[field?.type] ?? "written";
      if (!field || field.value === value || known.has(name)) continue;
      known.add(name);
      field.value = value;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      await flushPromises();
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
      if (again !== window) return;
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
  expect(asking.size).toBeGreaterThanOrEqual(5);
  expect(keeping.size).toBeGreaterThanOrEqual(3);
});
