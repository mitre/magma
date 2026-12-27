import { vi } from "vitest";

import { explore, fileOf, prepare, views } from "./explore";
import { findRule, readRules } from "./styleRules";

// What a user or an agent writes can be long, without a space. In a line with a button it then takes the button off the
// screen, unless it gives way. In a table it gives way only when its cell says how wide a word may be: without that limit
// the button leaves the screen, and with a break anywhere the ordinary words of the other cells break too. The test server
// makes every text long. The test opens every view, does everything a person can do there, and finds the long texts beside a
// button, a field or a link itself. It cannot measure where the button is, because the test browser places nothing. So it
// reads from the style sheets whether the text gives way, and whether the cells of a row have room beside each other.

const LONG = "~long";
const CONTROLS = "button, a, input, select, textarea, [role=button]";
// From here on the long texts of a row have room beside each other. In a narrower window the table scrolls: scrollingParts.test.js
const SCREEN = 1280;
const isForScreen = (media) => !/print/.test(media)
  && [...media.matchAll(/(min|max)-width:\s*([\d.]+)px/g)].every(([, side, width]) => (side === "min" ? width <= SCREEN : width >= SCREEN));
const PROPERTIES = ["overflow-wrap", "white-space", "display", "flex-direction", "flex-shrink", "flex", "min-width", "max-width", "font-size", "position", "overflow", "overflow-x"];
const { rules, names } = readRules(PROPERTIES, isForScreen);
const read = (element, name) => element.style.getPropertyValue(name) || findRule(rules, element, name)?.value || "";
const readInherited = (element, name) => (element ? read(element, name).replace("inherit", "") || readInherited(element.parentElement, name) : "");

const LETTER = 16;
// The size of the letters of an element. All styles here give it in rem or as a part of the size around it.
function readLetter(element) {
  if (!element) return LETTER;
  const [, number, unit] = read(element, "font-size").match(/^([\d.]+)(rem|em|%)$/) ?? [];
  if (unit === "rem") return number * LETTER;
  return readLetter(element.parentElement) * (unit ? number / (unit === "%" ? 100 : 1) : 1);
}
// A width in pixels, also of a calc(). Infinity for a word such as "none" or "max-content".
function toPixels(element, value) {
  const units = { px: 1, rem: LETTER, em: readLetter(element), vw: SCREEN / 100 };
  let text = value;
  while (/var\(/.test(text)) text = text.replace(/var\((--[\w-]+)\)/g, (_, name) => `(${names[name]})`);
  text = text.replace(/max\(([^(),]+),([^(),]+)\)/g, (_, one, other) => (toPixels(element, one) > toPixels(element, other) ? one : other));
  const parts = text.replace(/calc/g, "").match(/[\d.]+[a-z%]*|[-+*/()]/g) ?? [];
  const next = () => {
    const part = parts.shift();
    if (part === "(") { const inner = add(); parts.shift(); return inner; }
    const [, number, unit] = part?.match(/^([\d.]+)([a-z%]*)$/) ?? [];
    return number * (unit ? units[unit] : 1);
  };
  const multiply = () => { let all = next(); while (/^[*/]$/.test(parts[0])) all = parts.shift() === "*" ? all * next() : all / next(); return all; };
  function add() { let all = multiply(); while (/^[-+]$/.test(parts[0])) all = parts.shift() === "+" ? all + multiply() : all - multiply(); return all; }
  const width = add();
  return Number.isFinite(width) ? width : Infinity;
}

const files = import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**"], { query: "?raw", import: "default", eager: true });
const code = Object.values(files).join("\n");
// A page compares some words, such as "running", with its own. A time and the output of a command have a form of their own.
const isFixed = (text) => !text || code.includes(`"${text}"`) || code.includes(`'${text}'`) || /^\d{4}-\d\d-\d\dT|^[\d* ]+$/.test(text);
function lengthen(value, key) {
  if (typeof value === "string") return isFixed(value) || key === "result" ? value : value.replace(/#{(\w+\.[\w.]+)}/g, `#{$1${LONG}}`) + LONG;
  if (Array.isArray(value)) return value.map((item) => lengthen(item));
  // Some lists have the name of each host in front of it
  return value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([name, item]) => [item?.host === name ? name + LONG : name, lengthen(item, name)])) : value;
}

// What the server of explore.js leaves empty: the abilities that every new agent runs, the files of a command, the rules
// and relationships of a fact source, and a setting of a plugin, which names it itself
function fill(data) {
  if (Array.isArray(data)) return data.map(fill);
  if (data.deployments) return { ...data, bootstrap_abilities: data.deployments, deadman_abilities: data.deployments };
  if (data.reports_dir) return { ...data, [`demo.setting${LONG}`]: "x" };
  if (data.relationships) return { ...data, rules: [{ trait: "host.name", match: "lab", action: "DENY" }], relationships: [{ source: data.facts[0], edge: "has", target: data.facts[0] }] };
  if (data.executors?.[0].payloads) return { ...data, executors: data.executors.map((executor) => ({ ...executor, payloads: ["tool.sh"] })) };
  return data;
}

// The files with a table whose rows repeat and have a control
const withRows = Object.entries(files).filter(([, source]) => (
  [...source.matchAll(/^( *)tr\b.*v-for.*\n((?:\1 .*\n)+)/gm)].some(([, , row]) => /\b(button|input|select|textarea|a)\b[.(]/.test(row))
)).map(([file]) => file.replace("..", ""));

const isInline = (element) => /^inline/.test(read(element, "display")) || (!read(element, "display") && /^(a|b|button|code|em|i|input|label|select|small|span|strong)$/.test(element.localName));
const isLine = (element) => /^(table|tbody|thead|tr)$/.test(element.localName) || (/flex/.test(read(element, "display")) && !/column/.test(read(element, "flex-direction")));
const hasControl = (element) => element.matches(CONTROLS) || Boolean(element.querySelector(CONTROLS));

// The parts from a text up to the line that it shares with a control behind it, or nothing
function findWay(element) {
  const way = [element];
  for (let place = element.parentElement; place && place !== document.body; place = place.parentElement) {
    const own = way.at(-1);
    // A window or an open list lies above the page and pushes nothing
    if (/absolute|fixed/.test(read(own, "position"))) return undefined;
    const behind = [...place.children].slice([...place.children].indexOf(own) + 1).filter(hasControl);
    if (own.matches(CONTROLS)) behind.push(own);
    if (behind.length && (isLine(place) || (isInline(own) && behind.some(isInline)))) return way;
    way.push(place);
  }
  return undefined;
}

const isFlex = (element) => /flex/.test(read(element, "display"));
// A part may ask for a quarter of the screen. More than that leaves no room for the rest of its line.
const MOST = SCREEN / 4;

// Why a long text would push the button away
function findFault(element) {
  const way = findWay(element);
  // A part that hides or scrolls what is too wide for it does not grow
  if (!way || way.some((part) => /hidden|auto|scroll/.test(read(part, "overflow-x") || read(part, "overflow")))) return undefined;
  if (/nowrap|^pre$/.test(readInherited(element, "white-space"))) return "stays on one line";
  const stiff = way.find((part) => (read(part, "flex-shrink") === "0" || /^none|^\d+ 0/.test(read(part, "flex"))) && !read(part, "max-width"))
    ?? way.find((part) => /\d|content/.test(read(part, "min-width")) && toPixels(part, read(part, "min-width")) > MOST);
  if (stiff) return `is in <${stiff.localName} ${stiff.className}>, which does not get narrower`;
  const cell = element.closest("td");
  const wrap = readInherited(element, "overflow-wrap");
  // With "anywhere" a column can get as narrow as one letter, and then every word in it breaks
  if (wrap === "anywhere") return cell && !element.closest(CONTROLS) && !read(cell, "min-width") ? "lets its column get narrower than an ordinary word" : undefined;
  if (wrap !== "break-word") return "does not break";
  // Such a word breaks only when the part around it has a limit. The cell gives one to what is inside it, except to a
  // part of a line and to a part that is as wide as its content: these need a word of their own.
  if (!Number.isFinite(cell ? toPixels(cell, read(cell, "max-width")) : Infinity)) return "is as wide as its longest word";
  for (let part = element; part !== cell; part = part.parentElement) {
    const isPart = isFlex(part.parentElement) && !/column/.test(read(part.parentElement, "flex-direction"));
    if (isPart ? !/^0/.test(read(part, "min-width")) : isInline(part) && (part.matches("button") || read(part, "display")) && read(part, "max-width") !== "100%") return `is in <${part.localName} ${part.className}>, which is as wide as its longest word`;
  }
  return undefined;
}

const hasLongText = (element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.includes(LONG));
// A window or a list that opens above the page needs no room in the cell that it belongs to
const needsRoom = (element, cell) => element === cell || (!/absolute|fixed/.test(read(element, "position")) && needsRoom(element.parentElement, cell));

// The page beside the menu. The cells with a long text need room there, each as much as its limit.
const PAGE = toPixels(document.body, names["--page"]);
const getNeed = (row) => [...row.cells]
  .filter((cell) => cell.localName === "td" && [cell, ...cell.querySelectorAll("*")].some((part) => hasLongText(part) && needsRoom(part, cell)))
  .reduce((sum, cell) => sum + toPixels(cell, read(cell, "max-width") || "none"), 0);

const describe = (element) => `<${element.localName} ${element.className}> ${element.textContent.trim().replace(/\s+/g, " ").slice(0, 60)}`;

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("every long text beside a button gives way", async () => {
  prepare();
  const faults = new Set();
  const places = new Set();
  const lists = new Set();
  const seen = new Set();
  const rows = new Set();
  for (const [file, view] of Object.entries(views)) {
    await explore(view, () => {
      document.querySelectorAll("body *").forEach((element) => {
        if (element.closest("svg, option, textarea, script, style") || !hasLongText(element) || !findWay(element)) return;
        places.add(`${file}: ${describe(element)}`);
        seen.add(fileOf(element));
        const fault = findFault(element);
        if (fault) faults.add(`${file}: ${describe(element)} ${fault}`);
      });
      document.querySelectorAll("tr").forEach((row) => {
        if (row.closest(".modal") || !hasControl(row) || !row.textContent.includes(LONG)) return;
        rows.add(fileOf(row));
        if (getNeed(row) > PAGE) faults.add(`${file}: ${describe(row)} needs ${Math.round(getNeed(row))} pixels for its long texts, and the page has ${PAGE}`);
      });
      document.querySelectorAll("select").forEach((select) => {
        if (![...select.options].some(({ text }) => text.includes(LONG))) return;
        // Such a list is as wide as its longest name, or as the place for it, if nothing gives a measure
        const list = select.parentElement;
        if (!findWay(list)) return;
        lists.add(`${file}: ${select.id} ${select.options[0].text}`);
        if (!list.matches(".is-fullwidth") && !/\dr?em$|px$/.test(read(list, "max-width"))) faults.add(`${file}: <select ${select.id}> ${select.options[0].text} is as wide as its longest name`);
      });
    }, undefined, { answer: (path, data) => lengthen(fill(data)) });
  }
  expect([...faults].sort()).toEqual([]);
  expect(withRows.filter((file) => ![...seen].some((path) => path?.endsWith(file)))).toEqual([]);
  // As many as today. Lower them only with a reason.
  expect(PAGE).toBeGreaterThan(SCREEN / 2);
  expect(withRows.length).toBeGreaterThanOrEqual(9);
  expect(rows.size).toBeGreaterThanOrEqual(1);
  // The lists of the filters above the commands lie over the page, so they are not among them.
  expect(places.size).toBeGreaterThanOrEqual(60);
  expect(lists.size).toBeGreaterThanOrEqual(5);
}, 200000);
