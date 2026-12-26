import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";

import { explore, isChange, prepare, views } from "./explore";

// Somebody who chooses one object and then another one sees the last one, also when the answers for the first one come later.
// The test finds the pages, their lists and the requests itself. It compares each page with one that got all answers in order.
beforeAll(prepare);

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const SECOND = "-2";
const change = (value, names, add) => JSON.parse(JSON.stringify(value), (key, item) => (names.includes(key) && typeof item === "string" ? item + add : item));
// Two of each object, and everything that the server says about the second one has other words
function answer(path, data, url) {
  if (Array.isArray(data) && data.length === 1 && isObject(data[0])) {
    const second = Object.entries(change(data[0], ["name", "description"], " two"));
    const names = second.map(([name, value]) => [name, ["id", "ability_id", "adversary_id"].includes(name) ? value + SECOND : value]);
    return [data[0], Object.fromEntries(names)];
  }
  const isSecond = url.split("/").some((part) => part.endsWith(SECOND));
  return isSecond ? change(change(data, ["name", "description", "text"], " two"), ["id"], url.endsWith(SECOND) ? SECOND : "") : data;
}

const findLists = () => [...document.body.querySelectorAll("select")].filter((list) => [...list.options].filter(({ disabled }) => !disabled).length > 1);
async function choose(list, option) {
  vi.setSystemTime(Date.now() + 1);
  option.selected = true;
  list.dispatchEvent(new Event("change", { bubbles: true }));
  await flushPromises();
}
const readPage = () => document.body.textContent.replace(/\s+/g, " ");

// Opens the page, chooses the first object, presses one button, and goes on to the next object. With `isLate`, all answers
// for the first object come at the end.
async function visit(view, listIndex, buttonIndex, isLate) {
  let held = null;
  let result = null;
  const refuse = (method, url) => {
    if (isChange(method, url)) return new Error("refused");
    return held ? new Promise((resolve) => { held.push(resolve); }) : undefined;
  };
  await explore(view, async () => {
    const list = findLists()[listIndex];
    if (!list) return;
    const options = [...list.options].filter(({ disabled, value }) => !disabled && value);
    if (options.length < 2) return;
    // The button is there only after something was chosen
    await choose(list, options[0]);
    const buttons = [...document.body.querySelectorAll("button:not(:disabled)")].filter((button) => !button.closest(".modal:not(.is-active)"));
    if (buttonIndex >= 0) buttons[buttonIndex]?.click();
    await flushPromises();
    if (!list.isConnected) return;
    await choose(list, options[1]);
    if (isLate) held = [];
    await choose(list, options[0]);
    const waiting = held ?? [];
    held = null;
    await choose(list, options[1]);
    waiting.forEach((resolve) => resolve());
    await flushPromises();
    result = { page: readPage(), count: buttons.length, requests: waiting.length, name: `${options[0].text} | ${buttons[buttonIndex]?.textContent.trim() ?? ""}` };
  }, undefined, { answer, refuse, isOnlyOpened: true });
  return result;
}

let count = 0;
test.each(Object.keys(views))("%s shows what was chosen last", async (file) => {
  const wrong = [];
  for (let list = 0, buttons = 0; buttons !== null; list += 1) {
    buttons = null;
    for (let button = -1; button < (buttons ?? 0); button += 1) {
      const late = await visit(views[file], list, button, true);
      if (!late) {
        if (button < 0) break;
        continue;
      }
      buttons = late.count;
      if (!late.requests) continue;
      count += late.requests;
      const inOrder = await visit(views[file], list, button, false);
      if (late.page !== inOrder.page) wrong.push(late.name);
    }
  }
  expect(wrong).toEqual([]);
}, 300000);

test("requests were held back", () => {
  // As many as today. Lower it only with a reason.
  expect(count).toBeGreaterThanOrEqual(22);
});
