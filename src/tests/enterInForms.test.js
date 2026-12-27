import { vi } from "vitest";

import { explore, fileOf, prepare, views } from "./explore";

// Enter in a field sends a form. When the page does not take care of that itself, the browser loads the whole page anew, and
// everything that was typed is gone. The test finds the pages, their windows and their forms itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const codes = import.meta.glob(["../**/*.vue", "!../plugins/**"], { eager: true, query: "?raw", import: "default" });
// "form", "form.box", "form(ref=...)", each at the start of a line
const written = Object.entries(codes).filter(([, code]) => /^ *form(?:[.#(].*)?$/m.test(code.split("<template")[1] ?? "")).map(([file]) => nameOf(file)).sort();

// What the browser does on Enter: it presses the button that sends the form, or sends it without one
function staysOnThePage(form) {
  let isLeft = false;
  const note = (event) => {
    isLeft = !event.defaultPrevented;
    event.preventDefault();
  };
  window.addEventListener("submit", note);
  const button = form.querySelector("button:not([type=button], [type=reset], :disabled), input[type=submit]:not(:disabled)");
  if (button) button.click();
  else form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  window.removeEventListener("submit", note);
  return !isLeft;
}

const seen = new Set();
test.each(Object.keys(views))("Enter in a form of %s does not load the page anew", async (file) => {
  const faulty = new Set();
  const known = new WeakSet();
  const look = () => [...document.body.querySelectorAll("form")].filter((form) => !known.has(form)).forEach((form) => {
    known.add(form);
    const name = nameOf(fileOf(form) ?? file);
    seen.add(name);
    if (!staysOnThePage(form)) faulty.add(name);
  });
  await explore(views[file], look, undefined, { refuse: (method) => (method === "GET" ? undefined : new Error("refused")) });
  expect([...faulty]).toEqual([]);
}, 300000);

test("every form was found", () => {
  expect([...seen].sort()).toEqual(written);
  // As many as today. Lower it only with a reason.
  expect(written.length).toBeGreaterThanOrEqual(11);
});
