import { readFileSync } from "node:fs";

import { readNames, toPixels } from "./cssLengths";

// The sizes that all pages share: each has a smallest and a largest value and grows evenly between them. The test finds the
// sizes in the sheet itself.
const sheet = readFileSync("src/assets/css/sizes.css", "utf8");
const names = readNames(sheet);
const sizes = Object.keys(names).filter((name) => name.startsWith("--size-"));
const limits = Object.fromEntries(["least-width", "least-height", "most-width", "most-height", "left-width", "left-height"].map((name) => [name, Number(names[`--window-${name}`])]));
const measure = (name, width, height) => toPixels(names[name], { names, width, height });
const least = [limits["least-width"], limits["least-height"]];
const most = [limits["most-width"], limits["most-height"]];
const between = (part) => least.map((side, index) => side + part * (most[index] - side));

test("the limits of the window stand in one place", () => {
  expect(least).toEqual([1024, 768]);
  expect(most).toEqual([1920, 1080]);
  const code = sheet.replace(/\/\*.*?\*\//gs, "");
  Object.values(limits).forEach((limit) => expect(code.match(new RegExp(`(?<![\\d.])${limit}(?![\\d.])`, "g"))).toHaveLength(1));
});

test.each(sizes)("%s has a smallest and a largest value and grows evenly", (name) => {
  const [smallest, largest] = [measure(name, ...least), measure(name, ...most)];
  expect(smallest).toBeGreaterThan(0);
  expect(largest).toBeGreaterThanOrEqual(smallest);
  [[320, 240], [limits["left-width"], limits["left-height"]]].forEach((small) => expect(measure(name, ...small)).toBeCloseTo(smallest));
  expect(measure(name, 5000, 3000)).toBeCloseTo(largest);
  [0.25, 0.5, 0.75].forEach((part) => expect(measure(name, ...between(part))).toBeCloseTo(smallest + part * (largest - smallest)));
});

test("everything fits into what is left of the smallest window", () => {
  const get = (name) => measure(`--size-${name}`, limits["left-width"], limits["left-height"]);
  expect(get("least")).toBeLessThan(limits["left-width"]);
  expect(get("window-large") + 2 * get("edge")).toBeLessThanOrEqual(get("least"));
  // Beside the open menu, without the space around a page of 1rem on each side
  const page = get("least") - get("menu") - 2 * get("letter");
  ["read", "table", "table-dense"].forEach((name) => expect(get(name)).toBeLessThanOrEqual(page));
  ["graph", "list", "chart", "frame"].forEach((name) => expect(get(name)).toBeLessThan(limits["left-height"] - get("bar")));
  // A panel leaves the larger part to its graph
  expect(get("beside")).toBeLessThan(page / 2);
});

test("no letter is too small to read", () => {
  const letters = sizes.filter((name) => name.startsWith("--size-letter"));
  expect(letters.length).toBeGreaterThanOrEqual(4);
  letters.forEach((name) => expect(measure(name, ...least)).toBeGreaterThanOrEqual(12));
});

test("the calculator does what a browser does", () => {
  const at = (value, more) => toPixels(value, { width: 1000, height: 500, ...more });
  expect(at("calc(100vw - 2 * 1.5rem)")).toBe(952);
  expect(at("clamp(10px, 50%, 40em)", { place: 2000 })).toBe(640);
  expect(at("max(12px, min(10vh, 3rem) / 2)")).toBe(24);
  expect(at("calc(-1 * var(--a) + 5px)", { names: { "--a": "var(--b)", "--b": "calc(2px + 1px)" } })).toBe(2);
  ["none", "max-content", "50%", "var(--unknown)", "1px 2px"].forEach((value) => expect(at(value)).toBeNaN());
});
