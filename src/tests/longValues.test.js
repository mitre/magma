import { vi } from "vitest";

import { explore, fileOf, prepare, views } from "./explore";
import { findRule, readRules } from "./styleRules";

// What a user or an agent writes can be long, without a space. In a line with a button it then takes the button off the
// screen, unless it may break anywhere. The test server makes every text long. The test opens every view, does everything
// a person can do there, and finds the long texts beside a button, a field or a link itself. It cannot measure where the
// button is, because the test browser places nothing. So it reads from the style sheets whether the text gives way.

const LONG = "~long";
const CONTROLS = "button, a, input, select, textarea, [role=button]";
// The narrowest screen for these pages
const SCREEN = 1280;
const isForScreen = (media) => !/print/.test(media)
  && [...media.matchAll(/(min|max)-width:\s*([\d.]+)px/g)].every(([, side, width]) => (side === "min" ? width <= SCREEN : width >= SCREEN));
const PROPERTIES = ["overflow-wrap", "white-space", "display", "flex-direction", "flex-shrink", "flex", "max-width", "position", "overflow", "overflow-x"];
const { rules } = readRules(PROPERTIES, isForScreen);
const read = (element, name) => element.style.getPropertyValue(name) || findRule(rules, element, name)?.value || "";
const readInherited = (element, name) => (element ? read(element, name).replace("inherit", "") || readInherited(element.parentElement, name) : "");

const files = import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**"], { query: "?raw", import: "default", eager: true });
const code = Object.values(files).join("\n");
// A page compares some words, such as "running", with its own. A time and the output of a command have a form of their own.
const isFixed = (text) => !text || code.includes(`"${text}"`) || code.includes(`'${text}'`) || /^\d{4}-\d\d-\d\dT|^[\d* ]+$/.test(text);
function lengthen(value, key) {
  if (typeof value === "string") return isFixed(value) || key === "result" ? value : value.replace(/#{(\w+\.[\w.]+)}/g, `#{$1${LONG}}`) + LONG;
  if (Array.isArray(value)) return value.map((item) => lengthen(item));
  return value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([name, item]) => [name, lengthen(item, name)])) : value;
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

// Why a long text would push the button away
function findFault(element) {
  const way = findWay(element);
  // A part that hides or scrolls what is too wide for it does not grow
  if (!way || way.some((part) => /hidden|auto|scroll/.test(read(part, "overflow-x") || read(part, "overflow")))) return undefined;
  if (/nowrap|^pre$/.test(readInherited(element, "white-space"))) return "stays on one line";
  if (readInherited(element, "overflow-wrap") !== "anywhere") return "does not break";
  const stiff = way.find((part) => (read(part, "flex-shrink") === "0" || /^none|^\d+ 0/.test(read(part, "flex"))) && !read(part, "max-width"));
  return stiff && `is in <${stiff.localName} ${stiff.className}>, which does not get narrower`;
}

const hasLongText = (element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.includes(LONG));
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
  for (const [file, view] of Object.entries(views)) {
    await explore(view, () => {
      document.querySelectorAll("body *").forEach((element) => {
        if (element.closest("svg, option, textarea, script, style") || !hasLongText(element) || !findWay(element)) return;
        places.add(`${file}: ${describe(element)}`);
        seen.add(fileOf(element));
        const fault = findFault(element);
        if (fault) faults.add(`${file}: ${describe(element)} ${fault}`);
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
  expect(withRows.length).toBeGreaterThanOrEqual(9);
  expect(places.size).toBeGreaterThanOrEqual(63);
  expect(lists.size).toBeGreaterThanOrEqual(5);
}, 200000);
