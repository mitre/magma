import { vi } from "vitest";

import { explore, fileOf, prepare, views } from "./explore";
import { findRule, readRules } from "./styleRules";

// A part that is wider than the window, such as a table, scrolls by itself. Something in it that is placed freely, such as the
// words for a screen reader, belongs to the nearest part with a "position". When that lies around the scrolling part, the words
// make the whole page wider and it scrolls, too. The test finds the pages, the parts that scroll and what lies in them itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

const { rules } = readRules(["position", "overflow", "overflow-x"]);
const read = (element, name) => findRule(rules, element, name)?.value ?? "";
const scrolls = (element) => ["overflow", "overflow-x"].some((name) => /auto|scroll/.test(read(element, name)));
const isHolding = (element) => !["", "static"].includes(read(element, "position"));

const nameOf = (element, file) => `${(fileOf(element) ?? file).split("/").at(-1)}: ${element.localName}.${[...element.classList].join(".")}`;
const kinds = new Map();
test.each(Object.keys(views))("what lies in a scrolling part of %s scrolls with it", async (file) => {
  const wrong = new Set();
  await explore(views[file], () => {
    for (const element of document.body.querySelectorAll("*")) {
      const name = nameOf(element, file);
      if (!kinds.has(name)) kinds.set(name, read(element, "position") === "absolute");
      if (!kinds.get(name)) continue;
      let part = element.parentElement;
      while (part !== document.body && !scrolls(part) && !isHolding(part)) part = part.parentElement;
      if (part === document.body || !scrolls(part)) continue;
      found.add(`${name} in ${nameOf(part, file)}`);
      if (!isHolding(part)) wrong.add(`${name} in ${nameOf(part, file)}`);
    }
  });
  expect([...wrong]).toEqual([]);
}, 300000);

const found = new Set();
test("such parts were found", () => {
  // As many as today. Lower it only with a reason.
  expect(found.size).toBeGreaterThanOrEqual(3);
});
