import { mount } from "@vue/test-utils";
import { parse } from "vue/compiler-sfc";

import StepLine from "@/components/operations/results/StepLine.vue";
import stepLine from "@/components/operations/results/StepLine.vue?raw";
import StepUses from "@/components/operations/results/StepUses.vue";
import stepUses from "@/components/operations/results/StepUses.vue?raw";
import { readOperation, readSteps } from "@/utils/operationResults";
import examples from "./fixtures/operationResultsExamples.json";

// Type: the boxes, the command or Details of a line stand in the row of another one, or in a row of their own. The test browser
// cannot place anything, so this reads the styles and fills the rows as a browser does. The steps are the ones of core, and
// every mix of uses, commands and reasons.

// From here on a step has columns
const LEAST_WIDTH = 700;
// A small window, where they stand one below the other
const SMALL_WIDTH = 400;

const stylesOf = (source) => parse(source).descriptor.styles.map(({ content }) => content).join("\n");

// Every declaration of a rule: { selector, media, name, value }
function readRules(css) {
  const sheet = document.createElement("style");
  sheet.textContent = css;
  document.head.append(sheet);
  const read = (rules, media = []) => [...rules].flatMap((rule) => (rule.cssRules && rule.media
    ? read(rule.cssRules, [...media, rule.media.mediaText])
    : rule.selectorText.split(/,(?![^(]*\))/).map((selector) => ({ selector: selector.trim(), media, style: rule.style }))));
  const rules = read(sheet.sheet.cssRules);
  sheet.remove();
  return rules;
}

const lineRules = readRules(stylesOf(stepLine));
const headingRules = readRules(stylesOf(stepUses));
const LIMIT = /\((min|max)-width:\s*(\d+)px\)/;
const limits = [...new Set([...lineRules, ...headingRules].flatMap(({ media }) => media).map((text) => Number(text.match(LIMIT)[2])))];
// Both sides of every width at which the styles change
const allWidths = [...new Set([SMALL_WIDTH, LEAST_WIDTH, ...limits.flatMap((limit) => [limit - 1, limit, limit + 1]), 1920])];
const widths = allWidths.filter((width) => width >= LEAST_WIDTH);
const smallWidths = allWidths.filter((width) => width <= Math.min(...limits));

const isFor = (width) => ({ media }) => media.every((text) => {
  const [, side, limit] = text.match(LIMIT);
  return side === "min" ? width >= Number(limit) : width <= Number(limit);
});
// How many classes and the like a selector names. The one that names more wins, then the later one. One of :is() counts.
const strength = (selector) => (selector.replace(/:is\([^)]*\)/g, ".one").match(/\.|:(?!not|has)|\[/g) ?? []).length;

function styleOf(element, width, rules = lineRules) {
  const own = rules.filter(isFor(width)).filter(({ selector }) => element.matches(selector));
  const style = {};
  own.map((rule, index) => ({ ...rule, index }))
    .sort((one, other) => strength(one.selector) - strength(other.selector) || one.index - other.index)
    .forEach(({ style: declared }) => Array.from(declared).forEach((name) => {
      const value = declared.getPropertyValue(name);
      if (name === "grid-column") [style["grid-column-start"], style["grid-column-end"]] = value.split("/").map((part) => part.trim());
      else style[name] = value;
    }));
  return style;
}

const countTracks = (columns) => columns.match(/[^\s(]+(\([^)]*\))?/g).length;

const WORDS = ["name", "what", "result", "own"];
const PARTS = ["place", ...WORDS, "mark", "open"];

// The row of each part, from 1: [{ name, line, row, from, to, margin, text }]
function placeParts(step, width) {
  const tracks = countTracks(styleOf(step, width)["grid-template-columns"]);
  const at = (line) => (Number(line) < 0 ? tracks + 2 + Number(line) : Number(line));
  const lines = [...step.querySelectorAll(".line")];
  const parts = [...step.children]
    .flatMap((part) => (styleOf(part, width).display === "contents" ? [...part.children] : part))
    .filter((part) => !part.matches(".more"))
    .map((part) => {
      const style = styleOf(part, width);
      const from = at(style["grid-column-start"]);
      const to = style["grid-column-end"] ? at(style["grid-column-end"]) : from + 1;
      const row = Number(style["grid-row"]) || 0;
      const name = PARTS.find((known) => part.classList.contains(known));
      const margin = parseFloat(style["margin-right"]) || 0;
      return { name, line: lines.indexOf(part.parentElement), row, from, to, margin, text: part.textContent.trim() };
    });
  const isFree = (part, row) => !parts.some((other) => other !== part && other.row === row && other.from < part.to && part.from < other.to);
  let [row, column] = [1, 1];
  parts.filter((part) => !part.row).forEach((part) => {
    if (part.from < column) row += 1;
    while (!isFree(part, row)) row += 1;
    part.row = row;
    column = part.from;
  });
  return parts;
}

function findFaults(step, width) {
  const parts = placeParts(step, width);
  const rowsOf = (...names) => parts.filter(({ name, text }) => names.includes(name) && text).map(({ row }) => row);
  const faults = [];
  const check = (isRight, fault) => isRight || faults.push(fault);
  parts.forEach((part) => {
    // Words with a margin leave room for Details
    const others = part.margin ? [] : parts.filter((other) => other !== part && !other.margin && other.row === part.row && other.from < part.to && part.from < other.to);
    check(!others.length, `${part.name} on ${others.map(({ name }) => name)}`);
  });
  // A command that belongs to no step has none
  const [number] = rowsOf("place");
  check(!number || rowsOf(...WORDS).includes(number), "the number stands alone");
  const [open] = rowsOf("open");
  check(!open || rowsOf(...WORDS, "mark").includes(open), "Details stands alone");
  // It opens the details of all lines, so it stands above them or at the first one
  check(!open || open <= Math.max(...parts.filter(({ line, name }) => line < 1 && name !== "open").map(({ row }) => row)), "Details stands at a later line");
  const isOnly = !parts.some(({ line }) => line > 0);
  step.querySelectorAll(".line").forEach((_, index) => {
    const rowOf = (name) => parts.find((part) => part.line === index && part.name === name)?.row;
    const [result, mark, own] = ["result", "mark", "own"].map(rowOf);
    // Where the boxes have a column of their own they stand beside the result, or beside the command if there is one for all
    const isBeside = parts.some(({ name, from }) => name === "mark" && from > 2);
    const near = isBeside ? [result, isOnly && rowsOf("what")[0]] : [result, result + 1];
    check(!mark || near.includes(mark), `line ${index + 1}: its boxes are away`);
    check(!own || own === Math.max(result, mark ?? 0) + 1, `line ${index + 1}: its command is away`);
  });
  return faults;
}

const lineFor = (step) => mount(StepLine, { props: { step, saveMark: () => {} } });
const sent = Object.values(examples).flatMap(({ operation, steps }) => [readSteps(steps, operation), readOperation(operation)])
  .flatMap(({ steps, other_runs }) => [...steps, ...other_runs.map((run) => ({ ...run, runs: [run], not_run: [] }))]);

const started = sent.flatMap(({ runs }) => runs).find((run) => run.started && run.command);
const run = (id, change = {}) => ({ ...started, link_id: id, command: "one", ...change });
const reason = (amount, text) => Array.from({ length: amount }, (_, index) => ({ paw: `${text}${index}`, host: `${text}-${index}`, text }));
const commands = {
  "no command": [],
  "one command": [run("a")],
  "one command that waits": [run("a", { started: false, state: "waiting" })],
  "the same command twice": [run("a"), run("b")],
  "several commands": [run("a"), run("b", { command: "two" }), run("c", { command: "three" })],
  "several commands, the first one waits": [run("a", { started: false, state: "waiting" }), run("b", { command: "two" })],
};
const reasons = { "no reason": [], "one reason": reason(1, "x"), "many computers": reason(5, "x"), "two reasons": [...reason(5, "x"), ...reason(1, "y")] };
const mixes = ["", "a"].flatMap((use) => Object.entries(commands).flatMap(([what, runs]) => Object.entries(reasons).flatMap(([why, not_run]) =>
  // Only a step without a command shows its values
  (runs.length ? [[]] : [[], ["port = 1"]]).map((set) => [
    [use ? "a use" : "a step", what, why, set.length ? "values" : ""].filter(Boolean).join(", "),
    { ...sent[0], label: `1${use}`, number: 1, use, runs, not_run, set },
  ])))).filter(([, { runs, not_run }]) => runs.length + not_run.length);

test("there is enough to place", () => {
  expect(limits.length).toBeGreaterThanOrEqual(3);
  expect(widths.length).toBeGreaterThanOrEqual(5);
  // As many as today. Lower them only with a reason.
  expect(sent.length).toBeGreaterThanOrEqual(83);
  expect(mixes.length).toBeGreaterThanOrEqual(52);
  const parts = placeParts(lineFor(mixes.find(([name]) => name === "a use, several commands, no reason")[1]).element, 1920);
  expect(new Set(parts.map(({ name }) => name))).toEqual(new Set(["place", "result", "mark", "own", "open"]));
});

test("the boxes, the command and Details stand beside their own line: the steps of core", () => {
  sent.forEach((step) => {
    const { element } = lineFor(step);
    widths.forEach((width) => expect([step.label, width, findFaults(element, width)]).toEqual([step.label, width, []]));
  });
});

test.each(mixes)("the boxes, the command and Details stand beside their own line: %s", (_, step) => {
  const wrapper = lineFor(step);
  widths.forEach((width) => expect([width, findFaults(wrapper.element, width)]).toEqual([width, []]));
  // The keyboard goes from the top to the bottom
  widths.forEach((width) => {
    const rows = placeParts(wrapper.element, width).filter(({ name }) => ["mark", "open"].includes(name)).map(({ row }) => row);
    expect(rows).toEqual([...rows].sort((one, other) => one - other));
  });
});

// Type: words stick out of their box in a small window, because they can neither go on in the next line nor be cut.
test("words have room in a small window", () => {
  const found = Array.from({ length: 25 }, (_, index) => ({ value: `value-${index}` }));
  const steps = [...sent, ...mixes.map(([, step]) => step)].flatMap((step) => [step, { ...step, runs: step.runs.map((run) => ({ ...run, found })) }]);
  const counts = { parts: 0, rows: 0, words: 0 };
  steps.forEach((step) => {
    const { element } = lineFor(step);
    // Only for screen readers, or with styles of their own
    element.querySelectorAll(".is-sr-only, .more").forEach((part) => part.remove());
    const parts = [...element.querySelectorAll("*")];
    const upTo = (part) => (part === element ? [part] : [part, ...upTo(part.parentElement)]);
    const hasWords = (part) => [...part.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && /\S\s+\S/.test(node.textContent));
    smallWidths.forEach((width) => {
      // One column: nothing stands beside something else
      placeParts(element, width).forEach(({ name, from, to }) => {
        expect([width, name, from, to]).toEqual([width, name, 1, 2]);
        counts.parts += 1;
      });
      const styles = new Map([element, ...parts].map((part) => [part, styleOf(part, width)]));
      const isAny = (part, name, value) => upTo(part).some((parent) => styles.get(parent)[name] === value);
      const spaceOf = (part) => upTo(part).map((parent) => styles.get(parent)["white-space"]).find(Boolean) ?? "normal";
      parts.filter((part) => styles.get(part).display === "flex").forEach((part) => {
        expect([width, part.className, styles.get(part)["flex-wrap"]]).toEqual([width, part.className, "wrap"]);
        counts.rows += 1;
      });
      parts.filter((part) => hasWords(part) && !isAny(part, "display", "none")).forEach((part) => {
        const canGoOn = ["normal", "pre-wrap"].includes(spaceOf(part));
        expect([width, part.textContent, canGoOn || isAny(part, "overflow", "hidden")]).toEqual([width, part.textContent, true]);
        counts.words += 1;
      });
    });
  });
  // As many as today. Lower them only with a reason.
  expect(smallWidths).toContain(SMALL_WIDTH);
  expect(counts.parts).toBeGreaterThanOrEqual(4968);
  expect(counts.rows).toBeGreaterThanOrEqual(2040);
  expect(counts.words).toBeGreaterThanOrEqual(4848);
});

test("the number of a heading keeps a column of its own, however long the words are, in every window", () => {
  const uses = ["a", "b"].map((use) => ({ ...sent[0], key: use, label: `1${use}`, number: 1, use, runs: [run(use)], not_run: [] }));
  const heading = mount(StepUses, { props: { uses, saveMark: () => {} } }).find(".step-heading").element;
  // What is beside the number has to be one part, in the second of two columns
  expect([...heading.children].map(({ className }) => className)).toEqual(["place", "words"]);
  allWidths.forEach((width) => {
    const { display, "grid-template-columns": columns } = styleOf(heading, width, headingRules);
    expect([width, display, countTracks(columns ?? "none")]).toEqual([width, "grid", 2]);
    expect([width, columns]).toEqual([width, expect.stringMatching(/ minmax\(0, 1fr\)$/)]);
  });
});

// A long profile has steps with three digits
test("the number of a step stays on one line, in every window", () => {
  const heading = mount(StepUses, { props: { uses: [{ ...sent[0], key: "a", number: 100, use: "a" }], saveMark: () => {} } });
  const places = [[heading.find(".step-heading > .place"), headingRules], [heading.find(".step > .place"), lineRules], [lineFor(sent[0]).find(".place"), lineRules]];
  allWidths.forEach((width) => places.forEach(([place, rules]) => {
    expect([width, styleOf(place.element, width, rules)["white-space"]]).toEqual([width, "nowrap"]);
  }));
});
