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
const LINE = ["outline", "outline-style", "outline-width", "outline-color"];
const BOX = ["box-shadow", "border-color", "background-color"];
// A colour that lets everything through is the last one, as in "rgba(0, 0, 0, 0)" and "rgb(0 0 0 / 0)"
const UNSEEN = /\b(none|transparent|initial|unset)\b|(a\([^)]*,|\/)\s*0\)/;
function isSeen(value) {
  // "0 0 0 2px red" has a size, "0 0 0 0 red" has none
  const sizes = value.split(/\s+(?![^(]*\))/).filter((part) => /^-?[\d.]/.test(part));
  return !UNSEEN.test(value) && (!sizes.length || sizes.some((size) => parseFloat(size) !== 0));
}

// The rules as they are while the keyboard is on a control, and what they change: the control itself, or a part beside it as in
// "input:focus + label::before". ".results :focus" is anything inside of the results.
const states = rules.map(({ selector, read }) => {
  // The test browser takes a control with the keyboard for one that is being pressed
  const [own, rest] = selector.replace(":not(:active)", "").split(FOCUS);
  if (rest === undefined) return { selector, read, place: "always" };
  const place = /[+~]/.test(rest) ? "beside" : /[\s>]/.test(rest) ? "inside" : "itself";
  return { selector: own.replace(/(^|[\s>+~])$/, "$1*") + (place === "beside" ? rest.replace(/::?(before|after)$/, "") : rest), read, place };
});
const invisible = states.filter(({ place, read }) => place === "always" && read("opacity") === "0");

const matches = (element) => ({ selector }) => !/::|:-|:active/.test(selector) && element.matches(selector);
// The rule that decides how an element looks while the keyboard is there: the strongest one
const lists = {};
function findRule(element, changed, name) {
  lists[changed + name] ??= states.filter(({ place, read }) => ["always", changed].includes(place) && read(name));
  return lists[changed + name].findLast(matches(element));
}
const hasLine = (element) => LINE.every((name) => isSeen(findRule(element, "itself", name)?.read(name) ?? "auto"));
const isChanged = (element, changed, names) => names.some((name) => {
  const rule = findRule(element, changed, name);
  return rule?.place === changed && isSeen(rule.read(name));
});
const isBesideChanged = (other) => Boolean(other) && (isChanged(other, "beside", [...LINE, ...BOX]) || isBesideChanged(other.nextElementSibling));

// The classes of an element and of all that it is in. While they stay the same, a control is looked at once.
const readClasses = (element) => (element ? `${element.className} < ${readClasses(element.parentElement)}` : "");
const done = new WeakMap();

const found = new Set();
test.each(Object.keys(views))("%s shows what the keyboard is on", async (file) => {
  const wrong = new Set();
  await explore(views[file], () => {
    for (const control of document.body.querySelectorAll(CONTROLS)) {
      // The keyboard does not go there
      if (control.matches(":disabled") || done.get(control) === readClasses(control)) continue;
      done.set(control, readClasses(control));
      const isInvisible = invisible.some(matches(control));
      if (!isInvisible && hasLine(control)) continue;
      found.add(describeElement(control));
      if (!isBesideChanged(control.nextElementSibling) && (isInvisible || !isChanged(control, "itself", BOX))) wrong.add(describeElement(control));
    }
  });
  expect([...wrong].sort()).toEqual([]);
}, 300000);

test("the controls were found", () => {
  // As many as today. Lower it only with a reason.
  expect(found.size).toBeGreaterThanOrEqual(48);
});
