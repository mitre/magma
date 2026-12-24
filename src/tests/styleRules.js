import { readFileSync } from "node:fs";
import { compileStyle, parse } from "vue/compiler-sfc";

// The rules of all style sheets, as the build makes them. The test browser cannot place or paint anything, so a test about
// that reads them. A rule for some screens only is among them, too.
const sources = import.meta.glob(["../**/*.vue", "!../plugins/**"], { eager: true, query: "?raw", import: "default" });
const components = import.meta.glob(["../**/*.vue", "!../plugins/**"], { eager: true, import: "default" });

const styles = [readFileSync("src/assets/css/custom-bulma.css", "utf8"), ...Object.entries(sources).flatMap(([filename, source]) => (
  parse(source, { filename }).descriptor.styles.map(({ content, scoped }) => compileStyle({ source: content, filename, scoped, id: components[filename].__scopeId ?? "" }).code)
))].join("\n");

const sheet = document.head.appendChild(document.createElement("style"));
sheet.textContent = styles;
const flatten = (list) => [...list].flatMap((rule) => (rule.media && rule.cssRules ? flatten(rule.cssRules) : rule));

// The more ids, classes and elements a selector names, the stronger it is
const strengthOf = (selector) => [/#/g, /[.[]|(?<!:):(?!:|not|is|has)/g, /(?<![\w.#:[="-])[a-z]/g].reduce((sum, kind) => sum * 100 + (selector.match(kind) ?? []).length, 0);

// One for each selector: { selector, read, isImportant, media }. read("margin-left") is the value, or "".
export const rules = flatten(sheet.sheet.cssRules).filter(({ selectorText }) => selectorText).flatMap(({ selectorText, style, parentRule }) => (
  selectorText.split(/,(?![^(]*\))/).map((selector) => ({
    selector: selector.trim(), read: (name) => style.getPropertyValue(name).trim(), isImportant: (name) => style.getPropertyPriority(name) === "important",
    media: parentRule?.media?.mediaText ?? "",
  }))
)).map((rule) => ({ ...rule, strength: strengthOf(rule.selector) })).sort((one, other) => one.strength - other.strength);
sheet.remove();

// The rules that set `name`. The last one that fits an element wins: "!important" is stronger than any selector.
export const orderRules = (list, name) => list.filter(({ read }) => read(name)).sort((one, other) => one.isImportant(name) - other.isImportant(name));

export const describeElement = (element) => [element.localName, ...element.classList].join(".");
