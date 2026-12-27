import { readFileSync } from "node:fs";
import { compileStyle, parse } from "vue/compiler-sfc";

// For tests about how something looks. Reads the style sheets as the build makes them and finds the rule that wins. The test
// browser cannot place or paint anything, and its getComputedStyle knows neither states nor which rule wins.
const sources = import.meta.glob(["../**/*.vue", "!../plugins/**"], { eager: true, query: "?raw", import: "default" });
const components = import.meta.glob(["../**/*.vue", "!../plugins/**"], { eager: true, import: "default" });

// The sheets that App.vue takes, in its order
const sheets = [...sources["../App.vue"].matchAll(/@import "\/([^"]+)"/g)].map(([, path]) => readFileSync(path, "utf8"));
const styles = [...sheets, ...Object.entries(sources).flatMap(([filename, source]) => (
  parse(source, { filename }).descriptor.styles.map(({ content, scoped }) => compileStyle({ source: content, filename, scoped, id: components[filename].__scopeId ?? "" }).code)
))].join("\n");

// `isRead` gets the words after @media and can leave out the rules for other screens
function readSheet(isRead = () => true) {
  const sheet = document.head.appendChild(document.createElement("style"));
  sheet.textContent = styles;
  const flatten = (list) => [...list].flatMap((rule) => {
    if (!rule.media || !rule.cssRules) return rule;
    return isRead(rule.media.mediaText) ? flatten(rule.cssRules) : [];
  });
  const list = flatten(sheet.sheet.cssRules).filter(({ selectorText }) => selectorText);
  sheet.remove();
  return list;
}
// Whether a rule with these words after @media holds in a window of this width. A list of them holds when one of its parts does.
export const fitsScreen = (media, width) => media.split(",").some((part) => !/print/.test(part)
  && [...part.matchAll(/(min|max)-width:\s*([\d.]+)px/g)].every(([, side, limit]) => (side === "min" ? limit <= width : limit >= width)));
const split = (selectorText) => selectorText.split(/,(?![^(]*\))/);

// How much a selector counts: names of elements, then classes and states, then ids. What is in :where() counts nothing.
function getWeight(selector) {
  const count = (pattern) => (selector.replace(/:where\([^)]*\)/g, "").match(pattern) ?? []).length;
  return count(/(?<![\w.#:[\]"=-])[a-z][\w-]*/gi) + 1e3 * count(/\.[\w-]+|\[[^\]]+\]|(?<!:):(?!:|not|is|has)[\w-]+/g) + 1e6 * count(/#[\w-]+/g);
}

// One for each selector, the strongest last: { selector, read, isImportant, media }. read("margin-left") is the value, or "".
// A rule for some screens only is among them, too.
export const rules = readSheet().flatMap(({ selectorText, style, parentRule }) => split(selectorText).map((selector) => ({
  selector: selector.trim(), read: (name) => style.getPropertyValue(name).trim(), isImportant: (name) => style.getPropertyPriority(name) === "important",
  media: parentRule?.media?.mediaText ?? "",
}))).sort((one, other) => getWeight(one.selector) - getWeight(other.selector));

// The rules that set `name`. The last one that fits an element wins: "!important" is stronger than any selector.
export const orderRules = (list, name) => list.filter(({ read }) => read(name)).sort((one, other) => one.isImportant(name) - other.isImportant(name));

export const describeElement = (element) => [element.localName, ...element.classList].join(".");

// The rules that set one of these properties, the one that wins last, and the values that have a name of their own
export function readRules(properties, isRead) {
  const list = [];
  const names = {};
  readSheet(isRead).forEach(({ selectorText, style }) => {
    Array.from(style).filter((name) => name.startsWith("--")).forEach((name) => { names[name] = style.getPropertyValue(name).trim(); });
    // Browsers skip a rule with a word of another browser. A pressed button is not a state in which people read.
    const selectors = split(selectorText).filter((selector) => !/::|:-|:active/.test(selector));
    properties.filter((name) => style.getPropertyValue(name)).forEach((name) => selectors.forEach((selector) => {
      const last = selector.replace(/:not\([^)]*\)/g, "").trim().split(/[\s>+~]+/).at(-1);
      list.push({
        name,
        value: style.getPropertyValue(name),
        weight: getWeight(selector) + (style.getPropertyPriority(name) ? 1e9 : 0),
        // A state becomes a word that the test can write on an element
        selector: selector.trim().replace(/:(hover|focus)(-visible|-within)?(?![\w-])/g, '[data-state~="$1"]'),
        // For a quick look, because there are thousands of rules
        tag: last.match(/^[a-z][\w-]*/i)?.[0],
        classes: last.match(/(?<=\.)[\w-]+/g) ?? [],
      });
    }));
  });
  return { rules: list.sort((a, b) => a.weight - b.weight), names };
}

export const findRule = (list, element, name) => list.findLast((other) => (
  other.name === name && (other.tag ?? element.localName) === element.localName
    && other.classes.every((word) => element.classList.contains(word)) && element.matches(other.selector)
));
