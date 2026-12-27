import { vi } from "vitest";

import { explore, fileOf, prepare, views } from "./explore";

// A press does one thing: a button inside something that takes a click itself must not do both. The test finds the pages and
// everything that takes a click itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const getHandlers = (element) => element[Object.getOwnPropertySymbols(element).find(({ description }) => description === "_vei")];
const takesClick = (element) => Boolean(getHandlers(element)?.onClick);
// Both do the same here: a person can press the row or the button in it
const SAME = ["DetailsTable: button.step-name"];

const inside = new Set();
test.each(Object.keys(views))("a button on %s does not press what is around it as well", async (file) => {
  const faulty = new Set();
  const known = new Set();
  const look = () => [...document.body.querySelectorAll("button:not(:disabled), a, input")].filter(takesClick).forEach((element) => {
    let around = element.parentElement;
    while (around && !takesClick(around)) around = around.parentElement;
    if (!around) return;
    const name = `${nameOf(fileOf(element) ?? file)}: ${element.localName}.${[...element.classList].filter((word) => !/^(is-|m[lrtbxy]?-|button$)/.test(word))[0] ?? element.textContent.trim()}`;
    if (known.has(name)) return;
    known.add(name);
    inside.add(name);
    // Listens where the press would arrive, before Vue does. So the button works, and nothing around it
    let isPassedOn = false;
    const own = getHandlers(around).onClick;
    const { value } = own;
    own.value = () => { isPassedOn = true; };
    // Vue ignores an event on its way up that is not newer than the part
    vi.setSystemTime(Date.now() + 1);
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    own.value = value;
    if (isPassedOn && !SAME.includes(name)) faulty.add(name);
  });
  await explore(views[file], look, undefined, { refuse: (method) => (method === "GET" ? undefined : new Error("refused")) });
  expect([...faulty]).toEqual([]);
}, 300000);

test("buttons inside something that takes a click were found", () => {
  expect([...inside]).toContain("Graph: button.Download Graph SVG");
  // As many as today. Lower it only with a reason.
  expect(inside.size).toBeGreaterThanOrEqual(3);
});
