import { vi } from "vitest";

import { explore, fileOf, prepare, views } from "./explore";
import { describeElement, orderRules, rules } from "./styleRules";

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

// A box to tick or a radio button, and its words, stand on one line. The words go below it when they are a block or may not be
// broken, unless something around both keeps them together.
const CHOICES = "input[type=radio], input[type=checkbox]";
const small = placed.filter(({ media }) => !/min-width/.test(media));
const lists = {};
const readStyle = (element, name) => (lists[name] ??= orderRules(small, name)).findLast(({ selector }) => element.matches(selector))?.read(name);
const isUnbroken = (element) => Boolean(element) && /^(nowrap|pre)$/.test(readStyle(element, "white-space") ?? (isUnbroken(element.parentElement) ? "nowrap" : ""));
function isBeside(words) {
  const box = words.parentElement;
  if (/flex/.test(readStyle(box, "display"))) return !box.matches(wrapping.join(",")) && !/column/.test(readStyle(box, "flex-direction"));
  return (readStyle(words, "display") ?? getComputedStyle(words).display) !== "block" && (!isUnbroken(words) || isUnbroken(box));
}

// These are older than this test, too. Their rows are flexible in a wide window only.
const olderWords = ["Auto close operation", "Keep open forever", "Pause on start", "Run immediately"];
const olderChoices = {
  OperationsView: olderWords.map((words) => `CreateModal: ${words}`),
  SchedulesView: olderWords.map((words) => `CreateScheduleModal: ${words}`),
};

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const found = new Set();
const foundChoices = new Set();
test.each(Object.keys(views))("%s starts every line at the same place", async (file) => {
  const wrong = new Set();
  const wrongChoices = new Set();
  await explore(views[file], () => {
    for (const box of document.body.querySelectorAll(wrapping.join(","))) {
      const [, ...parts] = [...box.children].filter(isPlaced);
      if (parts.length) found.add(describeElement(box));
      parts.filter((part) => part.matches(indented.join(","))).forEach((part) => wrong.add(`${describeElement(box)} > ${describeElement(part)}`));
    }
    for (const choice of document.body.querySelectorAll(CHOICES)) {
      const words = choice.nextElementSibling;
      // A switch is drawn beside its words, and its box is out of the line
      if (!words?.textContent.trim() || readStyle(choice, "position") === "absolute") continue;
      const name = `${nameOf(fileOf(choice) ?? file)}: ${words.textContent.trim()}`;
      foundChoices.add(name);
      if (!isBeside(words)) wrongChoices.add(name);
    }
  });
  expect([...wrong].sort()).toEqual(older[nameOf(file)] ?? []);
  expect([...wrongChoices].sort(), "words below their box").toEqual(olderChoices[nameOf(file)] ?? []);
}, 300000);

test("the parts were found", () => {
  // As many as today. Lower it only with a reason.
  expect(found.size).toBeGreaterThanOrEqual(27);
  expect([...found]).toContain("fieldset.mark");
  // The filters of an operation offer only what its commands have, and nothing where there is no choice
  expect(foundChoices.size).toBeGreaterThanOrEqual(35);
});
