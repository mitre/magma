import { readFileSync, rmSync, writeFileSync } from "node:fs";

import { readNames, toPixels } from "./cssLengths";
import { findSizes, followLetters } from "./findSizes";

// Every size on a page follows the window and has a smallest and a largest value. The named sizes in assets/css/sizes.css do
// that by themselves. The test finds the files of magma, and those of the plugins next to it, and the sizes in them itself.
// The folder olderSizes holds the places from before this rule, one list for each folder of files, so that people who repair
// different folders do not meet. A list only gets shorter: after a repair
//   UPDATE_SIZES=1 npm test -- src/tests/fixedSizes.test.js
// takes out what is in order now. It never adds anything, and a list that is empty goes away. This shows the places of a folder
// with their lines, as if they were new:
//   LIST_SIZES=src/views npm test -- src/tests/fixedSizes.test.js

const folderOf = (file) => file.split("/")[0];
const own = import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**"], { query: "?raw", import: "default", eager: true });
const ofPlugins = import.meta.glob("../../../*/{gui,static,templates}/**/*.{vue,js,html}", { query: "?raw", import: "default", eager: true });
// The test server hands out every style sheet empty, so they are read from the disk. The tests run in the folder of magma.
const sheets = import.meta.glob(["../assets/**/*.css", "../../../*/{gui,static,templates}/**/*.css"]);
// Like Caldera, takes a folder next to magma for a plugin only when it holds hook.py
const plugins = Object.keys(import.meta.glob("../../../*/hook.py")).map((path) => path.split("/")[3]);
const readSheets = Object.keys(sheets).map((path) => [path, readFileSync(`src/tests/${path}`, "utf8")]);
const sources = Object.fromEntries([...Object.entries(own), ...Object.entries(ofPlugins), ...readSheets].map(([path, source]) => (
  [path.replace("../../../", "").replace("../", "src/"), source]
)).filter(([file]) => ["src", ...plugins].includes(folderOf(file))));
const lists = import.meta.glob("./olderSizes/*.json", { import: "default", eager: true });
const older = Object.assign({}, ...Object.values(lists));

// What is no size on the screen, with the reason
const UNIT = "is a unit of a graph, which its zoom keeps between a half and one and a half pixels";
const ELSEWHERE = {
  "debrief/static/js/graph.js": "draws the graphs of the PDF report",
  "debrief/gui/views/debrief.vue: #debrief-graph ": "holds the graphs of the PDF report and is hidden",
  "debrief/gui/views/debrief.vue: div.d3-tooltip ": "stands in the hidden graph",
  "src/utils/graphConfig.js: config.node.focusring script width": UNIT,
  "src/utils/graphConfig.js: config.node.label script fontSize": UNIT,
  "src/utils/graphConfig.js: config.node.normal script radius": UNIT,
  "src/utils/graphConfig.js: config.path.hover script width": UNIT,
  "src/utils/graphConfig.js: config.path.normal script width": UNIT,
  "stockpile/templates/weather.html": "is a page that a payload reads",
};

// The sheets that every page has. When the letters there follow the window, everything in rem and em does too.
const taken = [...sources["src/App.vue"].matchAll(/@import "\/(src\/[^"]+)"/g)].map(([, path]) => sources[path]);
const names = readNames(sources["src/assets/css/sizes.css"]);
const smallest = { names, width: Number(names["--window-least-width"]), height: Number(names["--window-least-height"]) };
// How many rem the smallest letters have that people can read
const readable = toPixels(names["--size-letter-small"], smallest) / toPixels(names["--size-letter"], smallest);
const leastLetter = followLetters(taken.join("\n")) ? readable : 0;

const found = Object.entries(sources).flatMap(([file, source]) => findSizes(file, source, leastLetter).map((size) => (
  { ...size, file, name: `${size.element} ${size.property}: ${size.value}` }
)));
const isElsewhere = ({ file, name }) => Object.keys(ELSEWHERE).some((place) => `${file}: ${name}`.startsWith(place));
const places = found.filter((size) => !isElsewhere(size));
const isListed = (file) => !file.startsWith(process.env.LIST_SIZES ?? "?");
const describeSize = ({ file, line, name, fault }) => `${file}:${line} ${name} (${fault})`;

// What stands in one list and not in the other. The same size can stand in a file more than once.
function subtract(all, others) {
  const rest = others.map((size) => size.name ?? size);
  return all.filter((size) => {
    const place = rest.indexOf(size.name ?? size);
    if (place >= 0) rest.splice(place, 1);
    return place < 0;
  });
}
const sizesIn = (file) => places.filter((size) => size.file === file);
// The lists also hold the plugins, which are not always there
const isHere = (file) => ["src", ...plugins].includes(folderOf(file));
const listOf = (file) => (folderOf(file) === "src" ? file.split("/").slice(0, -1).slice(0, 3).join(".") : folderOf(file));

test("the pages were found", () => {
  // As many as today. Lower it only with a reason.
  expect(Object.keys(own).length).toBeGreaterThanOrEqual(115);
  expect(taken.filter(Boolean).length).toBeGreaterThanOrEqual(1);
  expect(Object.keys(sources).filter((file) => !sources[file])).toEqual([]);
});

const guis = [...new Set(Object.keys(import.meta.glob("../../../*/gui/**")).map((path) => path.split("/")[3]))].filter((folder) => plugins.includes(folder));
// Skipped when magma is not in the plugins folder of Caldera
test.skipIf(!guis.length)("the pages of every plugin with a gui folder were found", () => {
  expect(guis.filter((plugin) => !Object.keys(sources).some((file) => file.startsWith(`${plugin}/gui/`)))).toEqual([]);
});

// A browser leaves out a size with a name that it does not know, and says nothing
test("each named size has its value in sizes.css and nowhere else", () => {
  const named = Object.entries(sources).filter(([file]) => file !== "src/assets/css/sizes.css");
  const known = Object.keys(names);
  const find = (pattern) => named.flatMap(([file, source]) => [...source.matchAll(pattern)].map(([, name]) => `${file} ${name}`));
  expect(find(/(--size-[\w-]+)(?!\s*:|[\w-])/g).filter((place) => !known.includes(place.split(" ")[1]))).toEqual([]);
  expect(find(/(--size-[\w-]+)["']?\s*:/g)).toEqual([]);
});

test("no new size is fixed or has only one limit", () => {
  const added = Object.keys(sources).flatMap((file) => subtract(sizesIn(file), (isListed(file) && older[file]) || [])).map(describeSize);
  // Take a named size, var(--size-...), or give it both limits
  expect(added).toEqual([]);
});

test("the lists of older sizes hold nothing that was repaired", () => {
  const repaired = Object.fromEntries(Object.entries(older).filter(([file]) => isHere(file)).map(([file, names]) => [file, subtract(names, sizesIn(file))]));
  if (process.env.UPDATE_SIZES) {
    const rest = Object.entries(older).map(([file, names]) => [file, subtract(names, repaired[file] ?? [])]).filter(([, names]) => names.length);
    Object.keys(lists).forEach((path) => rmSync(`src/tests/${path}`));
    new Set(rest.map(([file]) => listOf(file))).forEach((list) => writeFileSync(
      `src/tests/olderSizes/${list}.json`, `${JSON.stringify(Object.fromEntries(rest.filter(([file]) => listOf(file) === list)), null, 2)}\n`,
    ));
  } else expect(Object.entries(repaired).filter(([, names]) => names.length)).toEqual([]);
});

test("each exception is still needed", () => {
  expect(Object.keys(ELSEWHERE).filter((place) => isHere(place) && !found.some(({ file, name }) => `${file}: ${name}`.startsWith(place)))).toEqual([]);
});

// Planted in small pages that nobody has: what is not in order stands in a line with "wrong"
const PAGES = {
  "page.vue": `
<script setup>
const options = { grid: { width: 640 }, pageSize: 50, strokeWidth: 8 }; // wrong
chart.attr("height", 300); // wrong
function draw(radius = 30) {} // wrong
const node = { size: isOpen ? 30 : 60 }; // wrong, wrong
const isOpen = true, size = 2, columns = 4, tabSize = 640, bufferSize = 4096;
</script>
<template lang="pug">
.box(style="width: 420px; color: red" title="wrong")
.panel(:style="{ maxHeight: isOpen ? '700px' : '0px' }" title="wrong")
.panel(:style="\`width: \${size}px; height: 300px\`" title="wrong")
.panel(:style="{ height: \`\${size}px\`, width: 'var(--size-window)' }")
table
  col(width="30%" title="wrong")
  col(width="100%")
svg(width="120" height="100%" title="wrong")
svg(:width="isOpen ? 640 : 0" title="wrong")
img(src="a.png" width="2" alt="200px")
select(size="6" title="wrong")
</template>
<style scoped>
.a { width: 800px; } /* wrong */
@media (max-width: 900px) {
  .a { height: 12em; } /* wrong */
  .b { height: var(--size-graph); }
}
.c { min-width: 100px; max-width: 400px; width: 50%; }
.d { width: clamp(200px, 60vw, 500px); height: calc(var(--size-bar) + 1px); }
.e { max-width: 300px; } /* wrong */
.f { font-size: 9PX; } /* wrong */
.g { width: 100%; height: 1px; line-height: 1.5; font-size: 110%; margin: 0 auto; flex: 1 1 0; }
.h { grid-template-columns: minmax(0, 1fr) auto 1.5em; min-height: 0; max-width: none; border: 5px solid; }
.i { min-width: 110px; } /* wrong */
.j { min-width: 110px; max-width: 110px; } /* wrong, wrong */
.k { flex: 25%; } /* wrong */
.l { flex: 0 0 200px; } /* wrong */
.m { grid-template-columns: 1em minmax(0, 1fr) 180px; } /* wrong */
.n { width: calc(100% - 220px); .o { height: 55px; } } /* wrong, wrong */
.p { --room: calc(100vw - 260px); } /* wrong */
.q { max-width: 75vw; } /* wrong */
.r { font: bold 14px/1.5 sans-serif; } /* wrong */
.s { max-width: min(30px, 100%); } /* wrong */
.t { min-width: 0; max-width: 400px; } /* wrong */
.u { width: calc(40% - var(--size-edge)); } /* wrong */
.v { width: calc(100% - var(--size-menu)); height: calc(var(--size-bar) + 20px); max-width: min(100%, var(--size-read)); }
.w { grid-template-columns: var(--size-menu) 800px; } /* wrong */
.x { grid-template-columns: repeat(auto-fit, minmax(800px, 1fr)); } /* wrong */
.y { min-width: 100px; width: 800px; max-width: 900px; } /* wrong */
.z { width: calc(var(--size-edge) + 800px); } /* wrong */
.aa { grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--size-field)), 1fr)); width: calc(var(--size-edge) + 2em); }
.ab { grid-template-columns: var(--size-menu) minmax(0, 1fr); min-width: 100px; width: 50%; max-width: 900px; }
.ac { --line: hsl(0deg, 0%, 71%); --back: linear-gradient(90deg, red 0%, blue 40%); }
.ad { background: url("data:image/svg+xml,width=300px"); padding: 40px; top: 70px; }
</style>
`,
  "script.js": `
const config = {
  node: { radius: 30 }, // wrong
  label: { fontSize: "12px", color: "#404040" }, // wrong
  path: { width: 2, lineWidth: 12 },
};
element.style.width = "95%"; // wrong
element.setAttribute("width", "400"); // wrong
const rows = list.length;
const side = { width: place.clientWidth - 40, height: given || 300 }; // wrong
const column = { width: place.clientWidth / 12, height: given || side.height };
`,
  "sheet.css": `
h1 { font-size: 48px; } /* wrong */
h2 { font-size: inherit; }
/* width: 800px; */
/*! A library | MIT License */
.library { width: 640px; }
`,
  "page.html": `<html><head><style>
.a { width: 500px } /* wrong */
</style></head><body>
<div style="height: 30vh" title="wrong"></div>
<p style="color: red" width="auto">width: 800px</p>
</body></html>`,
};
const countWrong = (source) => source.split("\n").flatMap((line, index) => Array((line.match(/wrong/g) ?? []).length).fill(index + 1));
test.each(Object.entries(PAGES))("planted sizes are found in a %s, and nothing else", (file, source) => {
  expect(findSizes(file, source, 0).map(({ line }) => line).sort((one, other) => one - other)).toEqual(countWrong(source));
});

test("sizes in rem and em are in order as soon as the letters of the page follow the window", () => {
  const styles = ".a { width: 20rem; font-size: 0.7em; } .b { max-width: 14rem; } .c { height: calc(100% - 3rem); } .d { width: 40%; } .e { width: calc(2rem + 40px); }";
  const list = "<template><select size='6'></select></template>";
  expect([0, 0.8].map((least) => findSizes("page.vue", list, least).length)).toEqual([1, 0]);
  const find = (least) => findSizes("sheet.css", styles, least).map(({ element }) => element);
  expect(find(0)).toEqual([".a", ".b", ".c", ".d", ".e"]);
  expect(find(0.8)).toEqual([".d", ".e"]);
  // Then letters in rem are too small to read when they have less rem than the smallest letters of the set
  const letters = ".a { font-size: 0.7rem; } .b { font: 0.75rem monospace; } .c { font-size: 0.8rem; } .d { font-size: 0.7em; } .e { width: 0.5rem; }";
  expect(findSizes("sheet.css", letters, 0.8).map(({ element, fault }) => `${element} ${fault}`)).toEqual([".a too small", ".b too small"]);
  expect(readable).toBeCloseTo(0.8);
  expect(followLetters("/* html { font-size: var(--size-letter); } */ html { font-size: 16px; }")).toBe(false);
  expect(followLetters("p { color: red } html { color: red; font-size: var(--size-letter); }")).toBe(true);
});
