import { flushPromises } from "@vue/test-utils";
import { getActivePinia } from "pinia";
import { vi } from "vitest";

import { explore, prepare, views } from "./explore";

// A page that was left does nothing more: it asks the server for nothing every few seconds, and the keys and the size of
// its boxes no longer reach it. Otherwise each visit makes the browser and the server busier. The test finds the pages itself, and
// what each of them starts. It leaves every page with all answers there, before the first one, and after each click.
// The words of a pop-up stay after the page
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(() => {
  prepare();
  // The test browser adds its own listeners when it reads a style for the first time
  getComputedStyle(document.body);
});

// What a page has started and not ended
let running;
const started = new Set();
// Options without a word about it, such as { passive: true }, do not capture
const key = (name, listener, options) => [name, listener, Boolean(typeof options === "object" ? options?.capture : options)];
const isSame = (one, other) => one.every((part, index) => part === other[index]);
beforeEach(() => {
  running = { timers: new Set(), listeners: [], boxes: new Set() };
  const start = globalThis.setInterval;
  const end = globalThis.clearInterval;
  vi.spyOn(globalThis, "setInterval").mockImplementation((action, time) => {
    // A number, as in a browser
    const id = Number(start(() => {}, 1e6));
    running.timers.add(id);
    started.add(`every ${time} ms`);
    return id;
  });
  vi.spyOn(globalThis, "clearInterval").mockImplementation((id) => {
    running.timers.delete(id);
    end(id);
  });
  // The test browser counts frames with an interval, which is no timer of the page. Here a frame comes at once, so a menu
  // that waits for two of them is open before the page is left.
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((action) => { action(performance.now()); return 0; });
  vi.spyOn(globalThis, "ResizeObserver").mockImplementation(function Observer() {
    this.observe = () => { running.boxes.add(this); started.add("size of a box"); };
    this.disconnect = () => running.boxes.delete(this);
  });
  for (const target of [window, document]) {
    const { addEventListener, removeEventListener } = target;
    vi.spyOn(target, "addEventListener").mockImplementation((...given) => {
      running.listeners.push([target, ...key(...given)]);
      started.add(given[0]);
      addEventListener.apply(target, given);
    });
    vi.spyOn(target, "removeEventListener").mockImplementation((...given) => {
      running.listeners = running.listeners.filter((other) => !isSame(other, [target, ...key(...given)]));
      removeEventListener.apply(target, given);
    });
  }
});
afterEach(() => {
  running.timers.forEach((id) => clearInterval(id));
  running.listeners.forEach(([target, name, listener, capture]) => target.removeEventListener(name, listener, capture));
  vi.mocked(globalThis.setInterval).mockRestore();
  vi.mocked(globalThis.clearInterval).mockRestore();
  vi.mocked(globalThis.ResizeObserver).mockRestore();
  vi.mocked(window.requestAnimationFrame).mockRestore();
  [window, document].forEach((target) => ["addEventListener", "removeEventListener"].forEach((name) => vi.mocked(target[name]).mockRestore()));
});
const findRunning = () => [...running.timers].map(() => "a timer").concat(
  running.listeners.map(([, name]) => `a listener for ${name}`), [...running.boxes].map(() => "the size of a box"),
);

const visited = {};
test.each(Object.keys(views))("%s ends what it has started", async (file) => {
  await explore(views[file], () => {}, undefined, { isOnlyOpened: true });
  expect(findRunning()).toEqual([]);
  // With every window and every list that a person can open. What the stores hold then is still there at the next visit.
  await explore(views[file], () => { visited[file] = JSON.stringify(getActivePinia().state.value); }, undefined, { isFilledIn: true });
  expect(findRunning()).toEqual([]);
}, 300000);

test.each(Object.keys(views))("%s starts nothing when an answer comes after it was left", async (file) => {
  const late = new Set();
  // Leaves the page after the first answer, after the second one, and so on
  for (let given = 0; ; given += 1) {
    const waiting = [];
    let count = 0;
    const refuse = () => {
      count += 1;
      return count > given ? new Promise((resolve) => { waiting.push(resolve); }) : undefined;
    };
    await explore(views[file], () => {}, undefined, { isOnlyOpened: true, refuse, state: JSON.parse(visited[file]) });
    if (!waiting.length) break;
    // The answers come one after the other, because a page can ask again after each of them
    while (waiting.length) {
      waiting.shift()();
      await flushPromises();
    }
    findRunning().forEach((name) => late.add(name));
    running.timers.forEach((id) => clearInterval(id));
  }
  expect([...late]).toEqual([]);
}, 300000);

test("the timers and the listeners were found", () => {
  // As many as today. Lower it only with a reason.
  expect([...started].sort()).toEqual(expect.arrayContaining(["keydown", "size of a box", "visibilitychange"]));
});
