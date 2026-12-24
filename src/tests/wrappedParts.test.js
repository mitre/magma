import { vi } from "vitest";

import { explore, prepare, views } from "./explore";
import { describeElement, rules } from "./styleRules";

// Parts that stand side by side go to the next line in a small window. There they start where the first line starts. So the
// room between them comes from `gap`: a margin before a part goes with it to the next line. The test browser cannot place
// anything, so this reads the styles. It finds the pages and the parts itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

const placed = rules.filter(({ selector }) => !/::|:-/.test(selector));
// margin: up, right, down, left. One that is left out is the one on the other side.
const readLeft = (read) => read("margin-left") || ((sides) => sides[3] ?? sides[1] ?? sides[0])(read("margin").split(/\s+/));
const wrapping = placed.filter(({ read }) => /(^|\s)wrap\b/.test(read("flex-wrap") || read("flex-flow"))).map(({ selector }) => selector);
const indented = placed.filter(({ read }) => parseFloat(readLeft(read)) > 0).map(({ selector }) => selector);

// Out of the line, so that they never stand beside the others
const isPlaced = (element) => !element.matches(".is-sr-only");

// These are older than this test. An entry has to go when its part is repaired.
const files = "div.field.is-grouped.is-grouped-multiline > div.control.ml-4";
const older = {
  AbilitiesView: [files],
  // The line between the buttons
  AdversariesView: ["div.button-row.is-flex.is-flex-wrap-wrap.is-align-items-center > div.vr", files],
  // 4 pixels, from Bulma
  OperationsView: ["span.icon-text > span.icon.has-text-warning"],
};

const found = new Set();
test.each(Object.keys(views))("%s starts every line at the same place", async (file) => {
  const wrong = new Set();
  await explore(views[file], () => {
    for (const box of document.body.querySelectorAll(wrapping.join(","))) {
      const [, ...parts] = [...box.children].filter(isPlaced);
      if (parts.length) found.add(describeElement(box));
      parts.filter((part) => part.matches(indented.join(","))).forEach((part) => wrong.add(`${describeElement(box)} > ${describeElement(part)}`));
    }
  });
  expect([...wrong].sort()).toEqual(older[file.match(/(\w+)\.vue$/)[1]] ?? []);
}, 300000);

test("the parts were found", () => {
  // As many as today. Lower it only with a reason.
  expect(found.size).toBeGreaterThanOrEqual(27);
  expect([...found]).toContain("fieldset.mark");
});
