import { readFileSync } from "node:fs";
import { parse } from "vue/compiler-sfc";

import { name as ownName } from "../../package.json";

// What a person reads about the project itself: whom to write to, and what a tab of the browser shows. The test finds the
// addresses, the words and the icons in the page, in the parts, and in those of the plugins next to it, itself.
const PROJECT = "caldera.apache.org";

const html = readFileSync("index.html", "utf8");
const page = new DOMParser().parseFromString(html, "text/html");
const sources = import.meta.glob(["../**/*.{vue,js}", "!../plugins/**", "!./**", "../../../*/gui/**/*.vue"], { query: "?raw", import: "default", eager: true });
const templates = Object.entries(sources).filter(([file]) => file.endsWith(".vue")).map(([file, source]) => [file, parse(source).descriptor.template?.content ?? ""]);

test("every mail address is one of the project", () => {
  // An address ends in letters. "canvas-confetti@1.9.2" is a package.
  const addresses = Object.entries({ ...sources, "index.html": html }).flatMap(([file, text]) => [...text.matchAll(/[\w.+-]+@([\w-]+(\.[\w-]+)*\.[a-z]{2,})\b/gi)].map(([address, place]) => ({ file, address, place })));
  expect(addresses.filter(({ place }) => place !== PROJECT)).toEqual([]);
  // As many as today. Lower it only with a reason.
  expect(addresses.length).toBeGreaterThanOrEqual(1);
});

test("the pages show the name of the project, not the one of this package", () => {
  expect(page.title).toContain("Caldera");
  const isOwn = (text) => new RegExp(`\\b${ownName}\\b`, "i").test(text);
  expect([["index.html", page.title], ...templates].filter(([, text]) => isOwn(text)).map(([file]) => file)).toEqual([]);
  // As many as today. Lower it only with a reason.
  expect(templates.filter(([file]) => !file.startsWith("../../../")).length).toBeGreaterThanOrEqual(60);
});

// The tab in front and the ones behind it, in the light and in the dark theme of Chrome and Firefox
const TABS = { "light, Chrome": ["#ffffff", "#dee1e6"], "dark, Chrome": ["#35363a", "#202124"], "light, Firefox": ["#ffffff", "#f0f0f4"], "dark, Firefox": ["#42414d", "#1c1b22"] };
// The least contrast for a picture, from the accessibility guidelines (WCAG 2.1, 1.4.11)
const LEAST_CONTRAST = 3;
function getLight(colour) {
  const [red, green, blue] = [1, 3, 5].map((start) => parseInt(colour.slice(start, start + 2), 16) / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
function getContrast(one, other) {
  const [dark, light] = [one, other].map(getLight).sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

test("the icon can be seen in a light and in a dark tab", () => {
  const icons = [...page.querySelectorAll("link[rel~=icon]")].map((link) => link.getAttribute("href").replace(/^\//, ""));
  expect(icons.length).toBeGreaterThanOrEqual(1);
  icons.forEach((icon) => {
    const picture = new DOMParser().parseFromString(readFileSync(icon, "utf8"), "image/svg+xml").documentElement;
    expect(picture.localName, icon).toBe("svg");
    // A tab has a square place for it
    const [, , width, height] = picture.getAttribute("viewBox").split(" ");
    expect(width).toBe(height);
    const colours = [...picture.querySelectorAll("[fill]")].map((shape) => shape.getAttribute("fill"));
    const unseen = Object.entries(TABS).filter(([, tabs]) => tabs.some((tab) => !colours.some((colour) => getContrast(colour, tab) >= LEAST_CONTRAST)));
    expect(unseen.map(([name]) => name)).toEqual([]);
  });
});
