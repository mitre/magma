import pug from "pug";
import { babelParse, compileStyle, parse, walk } from "vue/compiler-sfc";

// Finds the sizes in the source of a page that do not follow the window with a smallest and a largest value: in its styles, in
// style attributes, in attributes such as width, and as numbers with the name of a size in its scripts.
// It does not see: margins and paddings, clamp() with limits that leave nothing to follow, the short forms "grid-template" and
// "columns", a number that a script puts together with its unit or gives to a name without a size in it, and a box in rem that is
// wider than the smallest window. These show in a browser only.
const BOX = /^((min-|max-)?(width|height|inline-size|block-size)|flex(-basis)?|grid-(template|auto)-(columns|rows)|column-width)$/;
const TEXT = /^(font(-size)?|line-height)$/;
const isSize = (property) => BOX.test(property) || TEXT.test(property);
const LENGTH = /(?<![\w.#-])[-+]?(\d*\.?\d+)(px|pt|pc|in|cm|mm|rem|em|ch|ex|vw|vh|vmin|vmax|[dsl]v[wh]|%|fr)(?![\w%])/g;
const WINDOW = /^(v\w+|[dsl]v[wh]|%|fr)$/;
const LETTER = /^(rem|em|ch|ex)$/;
const IN_PIXELS = { px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 38, mm: 3.8, rem: 16, em: 16, ch: 8, ex: 8 };
// In pixels: a line is no size
const LINE = 3;
// A sign beside the text is as large as its letters
const SIGN = 3;
// The numbers of rows and columns that a grid takes are its own. A track above this is a size, and so is what is added to one.
const TRACK = 48;

/*
 * What is wrong with a size, or "" when it is in order.
 *   leastLetter  0, or how many rem the smallest letters have that people can read. Then the letters of the page follow the
 *                window with both limits, and with them everything in rem and em.
 */
function judge(property, value, leastLetter) {
  if (/clamp\(/i.test(value)) return "";
  const hasLetters = leastLetter > 0;
  const isGrid = property.startsWith("grid-");
  // What stands beside a named size moves its limits a little
  const hasName = !isGrid && /var\(--size-/.test(value);
  // A part of a grid gives way down to the first value of minmax(), and with min() to the room that there is
  const inGrid = isGrid ? value.replace(/var\(--size-[\w-]+\)/g, "").replace(/\bmin\([^()]*(\([^()]*\)[^()]*)*\)/g, "").replace(/\bminmax\(([^,]*),[^()]*\)/g, "$1") : value;
  // Of the letters, a part is a part of the size around it
  const text = TEXT.test(property) ? inGrid.replace(/([\d.]+)%/g, (_, number) => `${number / 100}em`) : inGrid;
  const lengths = [...text.toLowerCase().matchAll(LENGTH)].map(([, number, unit]) => ({ number: Number(number), unit })).filter(({ number }) => number);
  if (/^font/.test(property) && lengths.some(({ number, unit }) => unit === "rem" && number < leastLetter)) return "too small";
  const isFine = ({ number, unit }) => (hasName && number * IN_PIXELS[unit] <= TRACK) || (LETTER.test(unit) && (hasLetters || (unit !== "rem" && number <= SIGN)));
  const follows = lengths.filter(({ unit }) => WINDOW.test(unit));
  const fixed = lengths.filter((length) => !WINDOW.test(length.unit) && !isFine(length));
  const isThin = fixed.every(({ number, unit }) => number * IN_PIXELS[unit] <= LINE);
  const isWhole = follows.every(({ number, unit }) => number === 100 && !/fr/.test(unit));
  if (isGrid) return fixed.some(({ number, unit }) => number * IN_PIXELS[unit] > TRACK) ? "fixed" : "";
  if (property.startsWith("flex")) {
    if (!isWhole) return "no limit";
    if (isThin) return "";
    return property === "flex" && !/^(0 0|none)/.test(value) ? "one limit" : "fixed";
  }
  if (!follows.length) {
    if (isThin) return "";
    return /^(min|max)-/.test(property) ? "one limit" : "fixed";
  }
  if (isWhole && isThin) return "";
  return /^(min|max)-/.test(property) || (/\b(min|max)\(/.test(value) && lengths.length > follows.length) ? "one limit" : "no limit";
}

const KEBAB = /(?<=[a-z])[A-Z]/g;
const toKebab = (name) => name.replace(KEBAB, (letter) => `-${letter}`).toLowerCase();
const nameOf = (node) => String(node?.name ?? node?.value ?? "");
// The values that a piece of code can have: both for `isOpen ? "34rem" : "0px"`, and the last for `given || 300`. What a text
// takes from elsewhere stands as a question mark. A size that is worked out from another one follows that.
function readValues(node) {
  if (/^(String|Numeric)Literal$/.test(node?.type)) return [String(node.value)];
  if (node?.type === "TemplateLiteral") return [node.quasis.map(({ value }) => value.raw).join("?")];
  return [node?.consequent, node?.alternate, node?.type === "LogicalExpression" && node.right].filter(Boolean).flatMap(readValues);
}

// What is written beside a colour is no size
const COLOR = /\b(rgb|hsl|hwb|lab|lch|oklab|oklch|color|color-mix|[\w-]*gradient)a?\(/i;
function findInStyles(source, filename, leastLetter) {
  const rules = [];
  const plugin = { postcssPlugin: "sizes", OnceExit: (root) => root.walkDecls((declaration) => {
    const around = [];
    for (let part = declaration.parent; part.type !== "root"; part = part.parent) around.unshift(part);
    let rule = rules.find(({ parent }) => parent === declaration.parent);
    if (!rule) {
      const words = around.map(({ selector, name, params }) => (selector ?? `@${name} ${params}`).replace(/\s+/g, " "));
      rules.push(rule = { parent: declaration.parent, element: words.join(" "), sizes: new Map() });
    }
    rule.sizes.set(declaration.prop.toLowerCase(), { value: declaration.value.replace(/\s+/g, " "), line: declaration.source.start.line });
  }) };
  const { errors } = compileStyle({ source, filename, id: "sizes", postcssPlugins: [plugin] });
  if (errors.length) throw errors[0];
  return rules.flatMap(({ element, sizes }) => [...sizes].flatMap(([property, { value, line }]) => {
    // A value with a name of its own, which other rules take
    const isNamed = /^--(?!size-)/.test(property) && value.search(LENGTH) >= 0 && !COLOR.test(value);
    if (!isNamed && !isSize(property)) return [];
    let fault = judge(isNamed ? "width" : property, value, leastLetter);
    const side = property.replace(/^(min|max)-/, "");
    const [least, most] = ["min", "max"].map((limit) => sizes.get(`${limit}-${side}`)?.value);
    // Both limits in one rule. Two that are the same leave nothing to follow, and a fixed size between them does not either.
    if (fault && least && most && ![least, most].some((limit) => /^(0|none|auto)$/.test(limit))) {
      fault = least === most || (property === side && fault === "fixed") ? "fixed" : "";
    }
    return fault ? { element, property, value, fault, line } : [];
  }));
}

const ATTRIBUTES = /^(width|height|font-size|cols|size)$/;
// Of a list or a field, these are rows or letters
const IN_LETTERS = /^(cols|size)$/;
const IN_ROWS = /(^|[a-z_-])(cols|rows)$/i;
const NUMBER = /^[\d.]+(px|rem|em|vh|vw|%)?$/;
const toUnit = (value, unit = "px") => (/^[\d.]+$/.test(value) ? value + unit : value);
const readPairs = (style) => style.split(";").map((pair) => pair.split(/:(.*)/s).map((text) => text?.trim()));
function findInAttributes({ element, attributes }, leastLetter) {
  return attributes.filter(({ name }) => name === "style" || ATTRIBUTES.test(name)).flatMap(({ name, value, isCode }) => {
    const code = isCode && babelParse(`(${value})`).program.body[0].expression;
    const values = isCode ? readValues(code) : [value];
    if (name !== "style") {
      return values.filter((text) => NUMBER.test(text)).map((text) => ({ element, property: `attribute ${name}`, value: text, fault: judge("width", toUnit(text, IN_LETTERS.test(name) ? "em" : "px"), leastLetter) }));
    }
    const pairs = values.flatMap(readPairs);
    if (isCode) {
      walk(code, { enter: ({ type, key, value: given }) => {
        if (type === "ObjectProperty") readValues(given).forEach((text) => pairs.push([toKebab(nameOf(key)), text]));
      } });
    }
    return pairs.filter(([property, text]) => text && isSize(property)).map(([property, text]) => (
      { element, property: `style ${property}`, value: text, fault: judge(property, text, leastLetter) }
    ));
  }).filter(({ fault }) => fault);
}

const describe = (tag, id, words) => `${tag}${id ? `#${id}` : ""}${words.filter(Boolean).map((word) => `.${word}`).join("")}`;
function readTemplate({ content, lang }) {
  const html = lang === "pug" ? pug.render(content, { doctype: "html" }) : content;
  const elements = [];
  (function read(node) {
    if (node.type === 1) {
      const attributes = node.props.map(({ type, name, value, arg, exp }) => (type === 6
        ? { name, value: value?.content ?? "" } : { name: name === "bind" ? arg?.content : undefined, value: exp?.content ?? "", isCode: true }));
      const get = (name) => attributes.find((attribute) => attribute.name === name && !attribute.isCode)?.value;
      elements.push({ element: describe(node.tag, get("id"), (get("class") ?? "").split(/\s+/)), attributes });
    }
    (node.children ?? []).forEach(read);
  }(parse(`<template>${html}</template>`, { sourceMap: false }).descriptor.template.ast));
  return elements;
}
const readPage = (source) => [...new DOMParser().parseFromString(source, "text/html").querySelectorAll("*")].map((element) => ({
  element: describe(element.localName, element.id, [...element.classList]), attributes: [...element.attributes].map(({ name, value }) => ({ name, value })),
}));

// The names that people give to sizes, and what only sounds like one
const SIZE_NAME = /(^|[a-z_-])(width|height|size|radius|cols|rows|distance)$/i;
const NO_SIZE = /^(page|file|chunk|batch|pool|stroke|line|border|max|total|buffer|cache|tab|block|queue|key)[-_]?size$|stroke-?width|border-?(width|radius)|line-?width/i;
const NAMING = { ObjectProperty: ["key", "value"], ObjectMethod: ["key"], ClassProperty: ["key", "value"], VariableDeclarator: ["id", "init"], AssignmentExpression: ["left", "right"], AssignmentPattern: ["left", "right"], FunctionDeclaration: ["id"] };
function findInScript(source, leastLetter) {
  const found = [];
  const names = [];
  const add = (name, node) => {
    if (!SIZE_NAME.test(name) || NO_SIZE.test(name)) return;
    readValues(node).filter((value) => NUMBER.test(value)).forEach((value) => {
      const fault = judge("width", toUnit(value, IN_ROWS.test(name) ? "em" : "px"), leastLetter);
      if (fault) found.push({ element: names.slice(-4, -1).join(".") || "script", property: `script ${name}`, value, fault, line: node.loc.start.line });
    });
  };
  const read = ({ type, ...node }) => {
    const [name, value] = NAMING[type] ?? [];
    return { name: name && nameOf(node[name].type?.endsWith("MemberExpression") ? node[name].property : node[name]), value: node[value] };
  };
  walk(babelParse(source, { sourceType: "unambiguous", errorRecovery: true }), {
    enter(node) {
      const { name, value } = read(node);
      if (name !== undefined) { names.push(name); add(name, value); }
      // chart.attr("width", 300)
      if (node.type === "CallExpression" && /^(attr|style|setAttribute|setProperty)$/.test(nameOf(node.callee.property))) {
        names.push("");
        add(nameOf(node.arguments[0]), node.arguments[1]);
        names.pop();
      }
    },
    leave(node) { if (NAMING[node.type]) names.pop(); },
  });
  return found;
}

// The parser gives no places of attributes in the source. So each takes the next line that holds its name and its value.
function addLines(source, sizes) {
  const lines = source.split("\n");
  const last = {};
  return sizes.map((size) => {
    const [kind, name] = size.property.split(" ");
    const key = Object.values(size).join();
    const line = lines.findIndex((text, index) => index >= (last[key] ?? 0) && text.includes(size.value) && text.includes(kind === "style" ? kind : name)) + 1;
    last[key] = line;
    return { ...size, line };
  });
}

// What stands behind the licence of a library, and what is pressed into one line, is not ours
const readOwn = (source) => (/^.{3000}/m.test(source) ? "" : source.split(/^\/\*!/m)[0]);

/*
 * All sizes of a file that are not in order: { element, property, value, fault, line }
 *   file         its name: the end says how to read it
 *   leastLetter  as for judge()
 */
export function findSizes(file, source, leastLetter) {
  const own = readOwn(source);
  if (file.endsWith(".css")) return findInStyles(own, file, leastLetter);
  if (file.endsWith(".js")) return findInScript(own, leastLetter);
  if (file.endsWith(".html")) {
    const styles = [...new DOMParser().parseFromString(own, "text/html").querySelectorAll("style")].map(({ textContent }) => textContent).join("\n");
    return [...findInStyles(styles, file, leastLetter), ...addLines(own, readPage(own).flatMap((element) => findInAttributes(element, leastLetter)))];
  }
  const { descriptor: { template, script, scriptSetup, styles }, errors } = parse(own, { filename: file });
  if (errors.length) throw errors[0];
  const below = ({ loc }, list) => list.map((size) => ({ ...size, line: size.line + loc.start.line - 1 }));
  return [
    ...[script, scriptSetup].filter(Boolean).flatMap((block) => below(block, findInScript(block.content, leastLetter))),
    ...(template ? below(template, addLines(template.content, readTemplate(template).flatMap((element) => findInAttributes(element, leastLetter)))) : []),
    ...styles.flatMap((block) => below(block, findInStyles(block.content, file, leastLetter))),
  ];
}

// The letters of the whole page have a named size: then everything in rem and em follows the window
export const followLetters = (styles) => /(^|[\s,}])(html|:root)\s*\{[^}]*font-size:\s*var\(--size-/.test(styles.replace(/\/\*.*?\*\//gs, ""));
