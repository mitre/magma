import { vi } from "vitest";

import { explore, fileOf, prepare, views } from "./explore";
import { describeElement, findRule, fitsScreen, readRules } from "./styleRules";

// A part that is wider than the window, such as a table, scrolls by itself. Something in it that is placed freely, such as the
// words for a screen reader, belongs to the nearest part with a "position". When that lies around the scrolling part, the words
// make the whole page wider and it scrolls, too. The test finds the pages, the parts that scroll and what lies in them itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

const { rules } = readRules(["position", "overflow", "overflow-x"]);
// What is written on the element itself comes first: the library places its pop-ups that way
const getStyle = (list, element, name) => element.style?.getPropertyValue(name) || (findRule(list, element, name)?.value ?? "");
const read = (element, name) => getStyle(rules, element, name);
const scrolls = (element) => ["overflow", "overflow-x"].some((name) => /auto|scroll/.test(read(element, name)));
const isHolding = (element) => !["", "static"].includes(read(element, "position"));

const nameOf = (element, file) => `${(fileOf(element) ?? file).split("/").at(-1)}: ${element.localName}.${[...element.classList].join(".")}`;
const kinds = new Map();

// What a table holds can need more room than there is, however narrow its columns are. So every table of a page stands in a part
// that scrolls, and nothing around that part grows with it. The first width is what the smallest screen leaves for the page.
const PROPERTIES = ["display", "flex-direction", "min-width", "max-width", "overflow", "overflow-x", "overflow-y", "position"];
const SCREENS = [944, 1024, 1920].map((width) => [width, readRules(PROPERTIES, (media) => fitsScreen(media, width)).rules]);
function findTableFault(table, list) {
  const get = (element, name) => getStyle(list, element, name);
  // When one direction does not show what is too long, the other one scrolls
  const overflowOf = (element) => get(element, "overflow-x") || get(element, "overflow") || (/auto|scroll|hidden/.test(get(element, "overflow-y")) ? "auto" : "visible");
  const isInRow = (element) => /flex|grid/.test(get(element.parentElement, "display")) && !/column/.test(get(element.parentElement, "flex-direction"));
  const isAsWide = (element) => (isInRow(element) || /inline-|table/.test(get(element, "display"))) && !/^0/.test(get(element, "min-width")) && !/\d/.test(get(element, "max-width"));
  let part = table.parentElement;
  while (part !== document.body && overflowOf(part) === "visible") part = part.parentElement;
  if (part === document.body) return "makes the whole page wider";
  if (/hidden|clip/.test(overflowOf(part))) return `is cut off by ${describeElement(part)}`;
  // A pop-up lies above the page and needs no room in it
  for (; part !== document.body && !/absolute|fixed/.test(get(part, "position")); part = part.parentElement) {
    if (overflowOf(part) === "visible" && isAsWide(part)) return `makes ${describeElement(part)} wider, and the page with it`;
  }
  return undefined;
}
const sources = import.meta.glob("../{views,components}/**/*.vue", { query: "?raw", import: "default", eager: true });
const withTable = Object.keys(sources).filter((file) => /^ *table\b/m.test(sources[file])).map((file) => file.replace("..", ""));
const seen = new Set();
const tables = new Map();
const isUnseen = (part) => withTable.some((file) => part?.endsWith(file)) && !seen.has(part);

test.each(Object.keys(views))("what lies in a scrolling part of %s scrolls with it, and so does every table", async (file) => {
  const wrong = new Set();
  const look = () => {
    for (const table of document.body.querySelectorAll("table")) {
      seen.add(fileOf(table));
      // A window is as wide as it may be, and its middle part scrolls: windowWidth.test.js
      if (table.closest(".modal")) continue;
      const name = `${nameOf(table, file)} in ${nameOf(table.parentElement, file)}`;
      if (!tables.has(name)) tables.set(name, SCREENS.map(([width, list]) => [width, findTableFault(table, list)]).filter(([, fault]) => fault));
      tables.get(name).forEach(([width, fault]) => wrong.add(`${name} ${fault} in a window of ${width} pixels`));
    }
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
  };
  // A click can fold up a part before what opens its table is pressed. Then everything is pressed again, from the last one on.
  if ([...await explore(views[file], look)].some(isUnseen)) await explore(views[file], look, undefined, { isFromTheEnd: true });
  expect([...wrong]).toEqual([]);
}, 300000);

const found = new Set();
test("such parts were found", () => {
  // As many as today. Lower it only with a reason. The menus of the steps lie above the window now, not in the frame of the table.
  expect(found.size).toBeGreaterThanOrEqual(2);
  expect(withTable.filter((file) => ![...seen].some((part) => part?.endsWith(file)))).toEqual([]);
  expect(tables.size).toBeGreaterThanOrEqual(12);
});
