import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";

import { explore, fileOf, isChange, prepare, views } from "./explore";
import { rules } from "./styleRules";

// What opens under the mouse, a menu or a pop-up, opens for the keyboard as well. The test finds the style rules, the pages and
// the parts that notice the mouse itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

// A style: ".menu:hover .items" shows what is not there otherwise
const SHOWS = { display: "none", visibility: "hidden", opacity: "0" };
// Not ":has(:focus)": while the keyboard goes from one item to the next, nothing has it for a moment, and the menu would close
const KEYBOARD = /:focus-within(:not\(:has\(:focus:not\(:focus-visible\)\)\))?/;
test("a style that shows something under the mouse shows it for the keyboard too", () => {
  const showing = rules.flatMap(({ selector, read }) => Object.entries(SHOWS)
    .filter(([name, hidden]) => /:hover[^,]*[\s>+~]/.test(selector) && read(name) && read(name) !== hidden)
    .map(([name]) => ({ selector, name, value: read(name) })));
  const hasTwin = ({ selector, name, value }) => (
    rules.some((rule) => KEYBOARD.test(rule.selector) && rule.selector.replace(KEYBOARD, ":hover") === selector && rule.read(name) === value)
  );
  expect(showing.filter((rule) => !hasTwin(rule)).map(({ selector }) => selector)).toEqual([]);
  expect(showing.length).toBeGreaterThanOrEqual(1);
});

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
// Vue keeps its handlers under this name
const getHandlers = (element) => element[Object.getOwnPropertySymbols(element).find(({ description }) => description === "_vei")];
const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]";
const refuse = (method, url) => (isChange(method, url) ? new Error("refused") : undefined);

const found = new Set();
test.each(Object.keys(views))("what opens under the mouse on %s opens for the keyboard", async (file) => {
  const mouseOnly = new Set();
  const known = new Set();
  let asked = [];
  // What the page shows after an action, and what it asks the server for
  async function act(action) {
    asked = [];
    // Vue ignores an event on its way up that is not newer than the part, and some requests wait a little before they go again
    vi.setSystemTime(Date.now() + 60000);
    action();
    await flushPromises();
    return { shown: document.body.innerHTML, asked };
  }
  const look = async () => {
    for (const element of document.body.querySelectorAll("*")) {
      const name = `${nameOf(fileOf(element) ?? file)}: ${element.localName}.${element.className}`;
      if (!element.isConnected || !getHandlers(element)?.onMouseenter || known.has(name)) continue;
      const point = (type) => act(() => element.dispatchEvent(new MouseEvent(type)));
      // The first time, some things are asked for only once
      await point("mouseenter");
      const closed = await point("mouseleave");
      const open = await point("mouseenter");
      await point("mouseleave");
      if (open.shown === closed.shown && !open.asked.length) continue;
      known.add(name);
      found.add(name);
      const control = element.matches(FOCUSABLE) ? element : element.querySelector(FOCUSABLE);
      const isOpen = ({ shown, asked: asks }) => shown === open.shown && open.asked.every((request) => asks.includes(request));
      if (!isOpen(await act(() => control?.focus())) && !isOpen(await act(() => control?.localName === "button" && control.click()))) mouseOnly.add(name);
      await act(() => control?.blur());
      await point("mouseleave");
    }
  };
  await explore(views[file], look, undefined, {
    refuse: (method, url) => {
      asked.push(`${method} ${url}`);
      // An output that could not be read is asked for again when somebody looks at it
      return url.endsWith("/result") ? new Error("refused") : refuse(method, url);
    },
  });
  expect([...mouseOnly]).toEqual([]);
}, 300000);

test("the parts that notice the mouse were found", () => {
  // As many as today. Lower it only with a reason.
  expect(found.size).toBeGreaterThanOrEqual(6);
});
