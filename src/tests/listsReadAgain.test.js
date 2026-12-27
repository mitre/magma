import { flushPromises } from "@vue/test-utils";
import { getActivePinia } from "pinia";
import { vi } from "vitest";

import { explore, fileOf, prepare, tellNews, views } from "./explore";

// Every list that a person looks at is the one that the server has now. Somebody else, or the same person in a second window,
// makes and deletes things while a page is open. So a list is read again when its window or its menu is opened, and when
// somebody comes back to the page from another window, or the server tells the page at once. The test finds the pages, their
// windows, menus and lists itself: a list is on the screen when the object is there that is deleted later.
beforeAll(prepare);

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const IDS = ["id", "ability_id", "adversary_id", "paw"];
const WORDS = ["name", "display_name", "description", "group"];
const GONE = "gone";
const MADE = "made";

// Another object of the same kind. Its id and its words end with `word`, the name of the list and this sign.
const END = "!";
function another(item, word, list) {
  const mark = `${word}-${list}${END}`;
  if (typeof item === "string") return item.replace(/[^/]+$/, mark);
  const hasName = "name" in item;
  return Object.fromEntries(Object.entries(item).map(([key, value]) => {
    if (IDS.includes(key)) return [key, `${value}-${mark}`];
    if (WORDS.includes(key)) return [key, mark];
    // A schedule has the name of its operation
    return [key, !hasName && value?.name ? another(value, word, list) : value];
  }));
}
const isList = (data) => Array.isArray(data) && data.length > 0 && (typeof data[0] === "string" || WORDS.some((word) => word in data[0]) || "task" in data[0]);

let isLater = false;
function answer(path, data) {
  const list = path.match(/\w{4,}/g).at(-1);
  const change = (items) => [...items, another(items.at(-1), isLater ? MADE : GONE, list)];
  if (isList(data)) return change(data);
  if (Array.isArray(data) || typeof data !== "object") return data;
  // The abilities that start an agent
  return "deployments" in data ? { ...data, deployments: data.deployments.map((id) => `${id}-${isLater ? MADE : GONE}-abilities${END}`).concat(data.deployments) } : data;
}

// The names of the lists that `element` shows with an object of this kind. A closed window is not on the screen.
function findLists(element, word) {
  const copy = element.cloneNode(true);
  if (!element.closest(".modal")) copy.querySelectorAll(".modal:not(.is-active)").forEach((window) => window.remove());
  return new Set([...copy.textContent.matchAll(new RegExp(`${word}-([a-z_]+)${END}`, "g"))].map(([, list]) => list));
}
// Whether somebody has opened an object of this list that is deleted later. It stays until the person leaves it, with
// everything that is typed there, or it goes away with all that belongs to it.
function isOpened(list = "\\w+") {
  const fields = Object.values(getActivePinia().state.value).flatMap(Object.entries);
  return new RegExp(`${GONE}-${list}${END}`).test(JSON.stringify(fields.filter(([name]) => name.startsWith("selected"))));
}

const comeBack = async () => {
  await tellNews();
  window.dispatchEvent(new Event("focus"));
  await flushPromises();
};
async function openMenu(menu) {
  ["mouseleave", "mouseenter", "focus"].forEach((name) => menu.dispatchEvent(new Event(name)));
  await flushPromises();
}
// The keyboard presses the button that says whether the menu is open. No mouse comes over the menu then.
async function pressMenu(menu) {
  menu.dispatchEvent(new Event("mouseleave"));
  await flushPromises();
  menu.querySelector("[aria-expanded]").click();
  await flushPromises();
}
const findWindows = () => [...document.body.querySelectorAll(".modal.is-active")];
const findMenus = () => [...document.body.querySelectorAll("select, .dropdown")].filter((menu) => !menu.closest(".modal, form"));

// The lists below are not read again. An entry has to go when its list is.
const known = {
  // The page of a plugin closes when this list says that the plugin is off, and with it what somebody types there. The
  // window that manages the plugins reads it.
  "a page that somebody comes back to": ["Navigation: plugins"],
  "a window that is opened": [],
  "a menu that is opened": ["Navigation, div: plugins"],
};
const found = Object.fromEntries(Object.keys(known).map((way) => [way, new Set()]));
const old = Object.fromEntries(Object.keys(known).map((way) => [way, new Set()]));

// Changes the server, does `act`, and looks whether `find()` shows the new lists
async function check(way, name, find, act) {
  const before = [...findLists(find(), GONE)].filter((list) => !isOpened(list));
  if (!before.length) return;
  const isOneOpened = isOpened();
  isLater = true;
  await tellNews();
  await act();
  isLater = false;
  const element = find();
  // What opens the window has gone, too, such as the row of an object
  if (!element) return;
  const [gone, made] = [findLists(element, GONE), findLists(element, MADE)];
  before.filter((list) => !isOneOpened || gone.has(list) || made.has(list)).forEach((list) => {
    found[way].add(`${name}: ${list}`);
    if (gone.has(list) || !made.has(list)) old[way].add(`${name}: ${list}`);
  });
}

test.each(Object.keys(views))("%s reads its lists again", async (file) => {
  let open = [];
  const onAction = async (repeat) => {
    for (const window of findWindows().filter((window) => !open.includes(window))) {
      const part = nameOf(fileOf(window) ?? file);
      const close = [...window.querySelectorAll("button")].find((button) => /^(cancel|close)$/i.test(button.textContent.trim()));
      const find = () => findWindows().find((other) => nameOf(fileOf(other) ?? file) === part);
      if (!close) continue;
      await check("a window that is opened", part, find, async () => {
        vi.setSystemTime(Date.now() + 1);
        close.click();
        await flushPromises();
        vi.setSystemTime(Date.now() + 1);
        await repeat();
      });
      await comeBack();
    }
    open = findWindows();
  };
  const look = async () => {
    for (const menu of findMenus()) {
      if (!menu.isConnected) continue;
      const name = `${nameOf(fileOf(menu) ?? file)}, ${menu.id || menu.localName}`;
      await check("a menu that is opened", name, () => menu, () => openMenu(menu));
      await comeBack();
      if (!menu.querySelector("[aria-expanded]")) continue;
      await check("a menu that is opened", `${name} with the keyboard`, () => menu, () => pressMenu(menu));
      await comeBack();
    }
    const name = nameOf(file) === "App" ? "Navigation" : nameOf(file);
    await check("a page that somebody comes back to", name, () => document.body, comeBack);
    await comeBack();
  };
  await explore(views[file], look, undefined, { answer, onAction });
}, 300000);

test.each(Object.keys(known))("%s shows what the server has now", (way) => {
  expect([...old[way]].sort()).toEqual(known[way]);
});

test("the lists were found", () => {
  // As many as today. Lower it only with a reason.
  const least = { "a page that somebody comes back to": 30, "a window that is opened": 16, "a menu that is opened": 7 };
  Object.entries(least).forEach(([way, count]) => expect(found[way].size, way).toBeGreaterThanOrEqual(count));
});
