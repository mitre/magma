import { vi } from "vitest";

import { explore, prepare, views } from "./explore";
import { describeElement, rules } from "./styleRules";

// Somebody without a mouse has to see what the keyboard is on. Browsers draw a line around it, unless a style takes the line
// away or the control itself cannot be seen. Then the control, or a part beside it, has to look different in another way. The
// test finds the pages and the controls itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

const CONTROLS = "a[href], button, input, select, textarea, [tabindex]";
// Not :not(:focus)
const FOCUS = /(?<!\():focus(?:-visible|-within)?(?![\w-])/;
const isNone = (value) => /^(none|0(px)?)(?!\S)/.test(value);

// Which controls, by the selector without the state. ".results :focus" is anything inside of the results.
const nameControl = (selector) => selector.split(FOCUS)[0].replace(/(^|[\s>+~])$/, "$1*");
const invisible = rules.filter(({ read }) => read("opacity") === "0").map(({ selector }) => selector);
const withoutLine = rules.filter(({ read }) => isNone(read("outline"))).map(({ selector }) => nameControl(selector));
const marks = rules.filter(({ selector, read }) => FOCUS.test(selector) && (
  ["box-shadow", "border-color", "background-color"].some((name) => read(name)) || (read("outline") && !isNone(read("outline")))
)).map(({ selector }) => selector);
// "input:focus + label::before" marks the label beside the field
const marksItself = marks.filter((selector) => !/[+~]/.test(selector.split(FOCUS).at(-1))).map(nameControl);
const marksBeside = marks.filter((selector) => /[+~]/.test(selector.split(FOCUS).at(-1))).map((selector) => selector.replace(FOCUS, "").replace(/::?(before|after)$/, ""));

const matches = (element, selectors) => selectors.some((selector) => !/::|:-/.test(selector) && element.matches(selector));
function isMarked(element, isInvisible) {
  const isBeside = (other) => other && (matches(other, marksBeside) || isBeside(other.nextElementSibling));
  return isBeside(element.nextElementSibling) || (!isInvisible && matches(element, marksItself));
}

const found = new Set();
test.each(Object.keys(views))("%s shows what the keyboard is on", async (file) => {
  const wrong = new Set();
  await explore(views[file], () => {
    for (const control of document.body.querySelectorAll(CONTROLS)) {
      const isInvisible = matches(control, invisible);
      if (!isInvisible && !matches(control, withoutLine)) continue;
      found.add(describeElement(control));
      if (!isMarked(control, isInvisible)) wrong.add(describeElement(control));
    }
  });
  expect([...wrong].sort()).toEqual([]);
}, 300000);

test("the controls were found", () => {
  // As many as today. Lower it only with a reason.
  expect(found.size).toBeGreaterThanOrEqual(49);
});
