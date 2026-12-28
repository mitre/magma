import { readFileSync } from "node:fs";
import { vi } from "vitest";

import { readNames, toPixels } from "./cssLengths";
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
// What the smallest screen leaves for the page: sizes.css. Already there the long texts of a row have room beside each other.
const sizes = readNames(readFileSync("src/assets/css/sizes.css", "utf8"));
const SCREEN = Number(sizes["--window-left-width"]);
const isForScreen = (media) => !/print/.test(media)
  && [...media.matchAll(/(min|max)-width:\s*([\d.]+)px/g)].every(([, side, width]) => (side === "min" ? width <= SCREEN : width >= SCREEN));
const PROPERTIES = ["overflow-wrap", "white-space", "display", "flex-direction", "flex-shrink", "flex", "min-width", "max-width", "font-size", "position", "overflow", "overflow-x", "flex-wrap", "padding", "padding-left"];
const { rules, names } = readRules(PROPERTIES, isForScreen);
const read = (element, name) => element.style.getPropertyValue(name) || findRule(rules, element, name)?.value || "";
const readInherited = (element, name) => (element ? read(element, name).replace("inherit", "") || readInherited(element.parentElement, name) : "");

const WINDOW = { width: SCREEN, height: Number(sizes["--window-left-height"]), names };
const root = toPixels(names["--size-letter"], WINDOW);
// The size of the letters of an element
function readLetter(element) {
  if (!element) return root;
  const around = readLetter(element.parentElement);
  const letter = toPixels(read(element, "font-size"), { ...WINDOW, root, letter: around, place: around });
  return Number.isNaN(letter) ? around : letter;
}
// A width in pixels. Infinity for a word such as "none" or "max-content".
function readWidth(element, value) {
  const width = toPixels(value, { ...WINDOW, root, letter: readLetter(element) });
  return Number.isNaN(width) ? Infinity : width;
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
    ?? way.find((part) => /\d|content/.test(read(part, "min-width")) && readWidth(part, read(part, "min-width")) > MOST);
  if (stiff) return `is in <${stiff.localName} ${stiff.className}>, which does not get narrower`;
  const cell = element.closest("td");
  const wrap = readInherited(element, "overflow-wrap");
  // With "anywhere" a column can get as narrow as one letter, and then every word in it breaks
  if (wrap === "anywhere") return cell && !element.closest(CONTROLS) && !read(cell, "min-width") ? "lets its column get narrower than an ordinary word" : undefined;
  if (wrap !== "break-word") return "does not break";
  // Such a word breaks only when the part around it has a limit. The cell gives one to what is inside it, except to a
  // part of a line and to a part that is as wide as its content: these need a word of their own.
  if (!Number.isFinite(cell ? readWidth(cell, read(cell, "max-width")) : Infinity)) return "is as wide as its longest word";
  for (let part = element; part !== cell; part = part.parentElement) {
    const isPart = isFlex(part.parentElement) && !/column/.test(read(part.parentElement, "flex-direction"));
    if (isPart ? !/^0/.test(read(part, "min-width")) : isInline(part) && (part.matches("button") || read(part, "display")) && read(part, "max-width") !== "100%") return `is in <${part.localName} ${part.className}>, which is as wide as its longest word`;
  }
  return undefined;
}

const hasLongText = (element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.includes(LONG));
// A window or a list that opens above the page needs no room in the cell that it belongs to
const needsRoom = (element, cell) => element === cell || (!/absolute|fixed/.test(read(element, "position")) && needsRoom(element.parentElement, cell));

// The page beside the menu and between its margins. The cells with a long text need room there, each as much as its limit, or as its
// smallest width when the text breaks anywhere.
const PAGE = readWidth(document.body, "calc(var(--size-least) - var(--size-menu) - 2rem)");
// A table in a box has the space at the sides of the box less
const IN_BOX = readWidth(document.body, "calc(var(--size-least) - var(--size-menu) - 2rem - 2 * 1.25rem)");
const readLeast = (cell) => readWidth(cell, read(cell, "min-width") || "0");
function getTextNeed(cell) {
  const text = [cell, ...cell.querySelectorAll("*")].find((part) => hasLongText(part) && needsRoom(part, cell));
  if (!text) return 0;
  return readInherited(text, "overflow-wrap") === "anywhere" ? readLeast(cell) : readWidth(cell, read(cell, "max-width") || "none");
}
const getSum = (list) => list.reduce((sum, need) => sum + need, 0);
const getNeed = (row) => getSum([...row.cells].filter(({ localName }) => localName === "td").map(getTextNeed));
// A row that is being filled in shares its columns with the values of the others. A cell with a field needs its smallest width, and
// one with buttons at least two letters for each of them. Nothing when no row is being filled in.
const FIELDS = "input:not([type=checkbox], [type=radio]), select, textarea";
function getNeedWithFields(table) {
  const rows = [...table.tBodies].flatMap((body) => [...body.rows]).filter(({ cells }) => ![...cells].some(({ colSpan }) => colSpan > 1));
  const find = (cell, selector) => [...cell.querySelectorAll(selector)].filter((element) => needsRoom(element, cell));
  if (!rows.some(({ cells }) => [...cells].some((cell) => find(cell, FIELDS).length))) return 0;
  const needs = rows.map(({ cells }) => [...cells].map((cell) => (
    find(cell, FIELDS).length ? readLeast(cell) : getTextNeed(cell) || 2 * readLetter(cell) * find(cell, "button").length
  )));
  return getSum(needs[0].map((_, column) => Math.max(...needs.map((row) => row[column] ?? 0))));
}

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
  const filled = new Set();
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
      document.querySelectorAll("table").forEach((table) => {
        const need = Math.round(getNeedWithFields(table));
        if (table.closest(".modal") || !need) return;
        filled.add(fileOf(table));
        const room = table.closest(".box") ? IN_BOX : PAGE;
        if (need > room) faults.add(`${file}: ${describe(table)} needs ${need} pixels while a row is filled in, and has ${room}`);
      });
      document.querySelectorAll("select").forEach((select) => {
        if (![...select.options].some(({ text }) => text.includes(LONG))) return;
        // Such a list is as wide as its longest name, or as the place for it, if nothing gives a measure
        const list = select.parentElement;
        if (!findWay(list)) return;
        lists.add(`${file}: ${select.id} ${select.options[0].text}`);
        if (!list.matches(".is-fullwidth") && !Number.isFinite(readWidth(list, read(list, "max-width")))) faults.add(`${file}: <select ${select.id}> ${select.options[0].text} is as wide as its longest name`);
      });
    }, undefined, { answer: (path, data) => lengthen(fill(data)) });
  }
  expect([...faults].sort()).toEqual([]);
  expect(withRows.filter((file) => ![...seen].some((path) => path?.endsWith(file)))).toEqual([]);
  // As many as today. Lower them only with a reason.
  expect(PAGE).toBeGreaterThan(SCREEN / 2);
  expect(withRows.length).toBeGreaterThanOrEqual(9);
  expect(rows.size).toBeGreaterThanOrEqual(1);
  expect(filled.size, [...filled].join()).toBeGreaterThanOrEqual(3);
  // The lists of the filters above the commands lie over the page, so they are not among them.
  expect(places.size).toBeGreaterThanOrEqual(60);
  expect(lists.size).toBeGreaterThanOrEqual(5);
}, 200000);

// A name of an ordinary length stays whole. The widest that facts usually have, and how wide a browser draws them, in the size of
// their letters. In a table with many columns the limit of its cell leaves room for the name. In any other table there is room, but
// the name does not share it with a mark behind it.
const FACT = "domain.user.password";
const EDGE = "has_password";
const DRAWN = { [FACT]: 10.4, [EDGE]: 6.7 };
const giveNames = (data) => JSON.parse(JSON.stringify(data), (key, value) => {
  if (key === "trait") return FACT;
  if (key === "edge") return EDGE;
  return value?.trait ? { ...value, origin_type: "IMPORTED" } : value;
});
// The space at each side of a cell. "0.5em 0.3em" says it, too, and the stronger rule counts.
function readPadding(cell) {
  const [short, side] = ["padding", "padding-left"].map((name) => findRule(rules, cell, name));
  return rules.indexOf(short) > rules.indexOf(side) ? short.value.split(" ")[1] ?? short.value : side.value;
}
function findBreak(element, cell) {
  const line = element.parentElement;
  if (line !== cell && isFlex(line) && line.children.length > 1 && !/^wrap/.test(read(line, "flex-wrap"))) return "shares its line with a mark";
  if (!cell.closest(".is-dense")) return undefined;
  const room = readWidth(cell, read(cell, "max-width")) - 2 * readWidth(cell, readPadding(cell));
  const need = DRAWN[element.textContent.trim()] * readLetter(element);
  return room < need ? `needs ${Math.ceil(need)} pixels and has ${Math.floor(room)}` : undefined;
}
test("the usual names of facts stay whole in a table", async () => {
  prepare();
  const faults = new Set();
  const cells = new Set();
  for (const [file, view] of Object.entries(views)) {
    await explore(view, () => document.querySelectorAll("td, td *").forEach((element) => {
      if (element.children.length || !(element.textContent.trim() in DRAWN) || element.closest("option")) return;
      const cell = element.closest("td");
      const name = `${file}: ${element.textContent.trim()} in column ${cell.cellIndex + 1} of ${fileOf(cell).split("/").at(-1)}`;
      cells.add(name);
      const fault = findBreak(element, cell);
      if (fault) faults.add(`${name} ${fault}`);
    }), undefined, { answer: (path, data) => giveNames(fill(data)) });
  }
  expect([...faults].sort()).toEqual([]);
  // As many as today. Lower it only with a reason.
  expect(cells.size).toBeGreaterThanOrEqual(5);
}, 200000);
