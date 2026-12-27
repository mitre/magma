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
// Not click(), which prepare() switches off for links
const pressButton = (button) => {
  vi.setSystemTime(Date.now() + 1);
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
};
const chooseSuggestion = async (field) => {
  field.dispatchEvent(new Event("focus"));
  await flushPromises();
  pressButton(field.parentElement.querySelector(".results [role=button]"));
};
// An ability that is chosen for a link opens the next step of its window. Nothing is written by that.
const findButtons = (window) => [...window.querySelectorAll(".modal-card-body button:not(:disabled), .modal-card-body [role=button]:not(.ability)")];
const findFolds = (window) => [...window.querySelectorAll(".modal-card-body [aria-expanded]")];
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
const findQuestion = () => document.body.querySelector(".modal.is-active [role=alertdialog]");

const isOpen = (window) => findWindows().includes(window);
// Returns a function that finds the window on top: the one that was opened last, wherever it stands on the page
function watchWindows() {
  let open = [];
  return () => {
    open = [...open.filter(isOpen), ...findWindows().filter((window) => !open.includes(window))];
    return open.at(-1);
  };
}
// Other windows can lie above it
async function leave(window) {
  for (let count = 0; count < 5 && isOpen(window) && !findQuestion(); count += 1) await pressEscape();
}

const asking = new Set();
const keeping = new Set();
const keys = new Set();
const presses = new Set();
const folds = new Set();
test.each(Object.keys(views))("Escape loses nothing that was written in a window of %s", async (file) => {
  const lost = new Set();
  const known = new Set();
  // What opens each window
  const openers = new Map();
  let open = [];
  // Somebody who has only unfolded a part has written nothing
  async function tryFolds(window, part) {
    for (const index of findFolds(window).keys()) {
      const fold = findFolds(window)[index];
      const name = `${part}: fold ${index}`;
      if (!fold || known.has(name)) continue;
      known.add(name);
      folds.add(name);
      pressButton(fold);
      await flushPromises();
      await leave(window);
      if (findQuestion()) {
        lost.add(`${name} asks for nothing`);
        await pressEscape();
        await pressEscape();
        await click(findQuestion().querySelector(".is-danger"));
      }
      await openers.get(part)();
      window = findWindows().find((other) => other === window || !open.includes(other)) ?? window;
    }
    return window;
  }
  async function tryFields(window, part) {
    // One field at a time, because the next one can be the search of a list
    const tries = findFields(window).flatMap((field, index) => [[index, write], ...(isEditor(field) ? [[index, pressTab]] : []), [index, chooseSuggestion]]);
    // A suggestion that is chosen, or a row that is added, is as much as a word
    tries.push(...[...findButtons(window).keys()].map((index) => [index, pressButton]));
    for (const [index, change] of tries) {
      const isButton = change === pressButton;
      const field = (isButton ? findButtons : findFields)(window)[index];
      // The next step of a window can have another field at the same place
      const name = `${part}: ${isButton ? field?.textContent.trim() || field?.ariaLabel : index} ${field?.className} ${change.name}`;
      const value = VALUES[field?.type] ?? "written";
      if (!field || (change === write && field.value === value) || (change === pressTab && !isEditor(field)) || known.has(name)) continue;
      known.add(name);
      const [before, textsBefore, count] = [field.value, JSON.stringify(read(window)), findWindows().length];
      await change(field, value);
      await flushPromises();
      const canDoNothing = isButton || change === chooseSuggestion;
      if (canDoNothing && textsBefore === JSON.stringify(read(window))) {
        // It has opened another window, or done something that no field shows. A suggestion can come later, in an empty field.
        if (!isButton) known.delete(name);
        if (findWindows().length > count) await pressEscape();
        if (!isOpen(window)) return;
        continue;
      }
      if (canDoNothing) presses.add(name);
      else if (field.value === before) lost.add(`${name} changes nothing`);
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
      if (isNew || window.contains(element)) await tryFields(isNew ? await tryFolds(window, part) : window, part);
    }
    open = findWindows();
  };
  for (const isFromTheEnd of [false, true]) {
    await explore(views[file], () => {}, undefined, { refuse, onAction, isFromTheEnd });
    open = [];
  }
  expect([...lost]).toEqual([]);
}, 300000);

// A question is there only while something would be lost: not after the window was saved, and not without its window or its page
const SENDS = /^(save|create|start|update|add|submit)/i;
const saved = new Set();
test.each(Object.keys(views))("%s asks nothing about what was saved", async (file) => {
  const wrong = new Set();
  let isTrying = false;
  let answers = [];
  const hold = (method, url) => {
    if (!isTrying) return refuse(method, url);
    return isChange(method, url) ? new Promise((resolve) => { answers.push(() => resolve(undefined)); }) : undefined;
  };
  const findTop = watchWindows();
  const onAction = async () => {
    const window = findTop();
    const button = [...window?.querySelectorAll("button:not(:disabled)") ?? []].reverse().find((other) => SENDS.test(other.textContent.trim()));
    if (!button || findQuestion()) return;
    const part = nameOf(fileOf(window) ?? file);
    if (saved.has(part)) return;
    // The same text once more counts as written, and the window still takes it
    const field = findFields(window)[0];
    if (field) write(field, field.value);
    await flushPromises();
    isTrying = true;
    await click(button);
    // Somebody wants to leave while the server is still at it. A window that keeps what was written asks nothing at any time.
    if (answers.length) {
      await pressEscape();
      if (findQuestion()) saved.add(part);
      answers.forEach((answer) => answer());
      await flushPromises();
      if (!isOpen(window) && findQuestion()) wrong.add(`${part}: the question stays without its window`);
      if (findQuestion()) await click(findQuestion().querySelector(isOpen(window) ? "button:not(.is-danger)" : ".is-danger"));
      if (isOpen(window)) await pressEscape();
      if (findQuestion()) {
        wrong.add(`${part}: asks after it was saved`);
        await click(findQuestion().querySelector(".is-danger"));
      }
    }
    [isTrying, answers] = [false, []];
  };
  for (const isFromTheEnd of [false, true]) await explore(views[file], () => {}, undefined, { refuse: hold, onAction, isFilledIn: true, isFromTheEnd });
  expect([...wrong]).toEqual([]);
}, 300000);

const leaving = new Set();
test.each(Object.keys(views))("a question on %s goes with the page", async (file) => {
  let isLeft = false;
  let isLeftOver = false;
  const findTop = watchWindows();
  await explore(views[file], () => {}, undefined, { refuse, onAction: async () => {
    const window = findTop();
    const field = window && !isLeft && findFields(window)[0];
    if (!field) return;
    write(field, VALUES[field.type] ?? "written");
    await flushPromises();
    await pressEscape();
    if (!findQuestion()) return;
    leaving.add(nameOf(fileOf(window) ?? file));
    isLeft = true;
    document.body.querySelector("[data-v-app]").__vue_app__.unmount();
    isLeftOver = Boolean(findQuestion());
  } });
  expect(isLeftOver).toBe(false);
}, 300000);

test("the windows with fields were found", () => {
  // As many as today. Lower it only with a reason.
  expect(saved.size).toBeGreaterThanOrEqual(6);
  expect(leaving.size).toBeGreaterThanOrEqual(4);
  expect(asking.size).toBeGreaterThanOrEqual(7);
  expect(keeping.size).toBeGreaterThanOrEqual(1);
  expect(keys.size).toBeGreaterThanOrEqual(2);
  expect(presses.size).toBeGreaterThanOrEqual(8);
  expect(folds.size).toBeGreaterThanOrEqual(3);
});
