// For tests about sizes. Works out a length of a style sheet in pixels, as a browser does. The test browser cannot do that.
const FUNCTIONS = {
  "(": (value) => value,
  "calc(": (value) => value,
  "min(": Math.min,
  "max(": Math.max,
  "clamp(": (least, value, most) => Math.max(least, Math.min(value, most)),
};

// `names` holds the values of the names that begin with "--", `root` and `letter` are the sizes of the letters of the page and of
// the element, and `place` is what 100% means. Not a number for a word such as "none".
export function toPixels(value, { width, height, names = {}, root = 16, letter = root, place = NaN }) {
  const units = { "": 1, px: 1, rem: root, em: letter, vw: width / 100, vh: height / 100, "%": place / 100 };
  let text = value;
  for (let depth = 0; depth < 20 && text.includes("var("); depth += 1) text = text.replace(/var\((--[\w-]+)\)/g, (_, name) => `(${names[name]})`);
  const parts = text.match(/[a-z]*\(|\d*\.?\d+[a-z%]*|[a-z-]{2,}|[-+*/,)]/gi) ?? [];
  const isNext = (...signs) => signs.includes(parts[0]);
  function next() {
    const part = parts.shift();
    if (part === "-") return -next();
    if (Object.hasOwn(FUNCTIONS, part)) {
      const given = [add()];
      while (parts.shift() === ",") given.push(add());
      return FUNCTIONS[part](...given);
    }
    const [, number, unit] = part?.match(/^([\d.]+)([a-z%]*)$/i) ?? [];
    return number * units[unit];
  }
  function multiply() {
    let all = next();
    while (isNext("*", "/")) all = parts.shift() === "*" ? all * next() : all / next();
    return all;
  }
  function add() {
    let all = multiply();
    while (isNext("+", "-")) all = parts.shift() === "+" ? all + multiply() : all - multiply();
    return all;
  }
  const all = add();
  return parts.length ? NaN : all;
}

// The names that a style sheet gives to its values
export const readNames = (sheet) => Object.fromEntries([...sheet.replace(/\/\*.*?\*\//gs, "").matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)].map(([, name, value]) => [name, value.trim()]));
