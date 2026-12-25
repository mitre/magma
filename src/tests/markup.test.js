import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findMarkup } from "./findMarkup";

// A text of an agent, a fact, a link or a file is shown as text. So a place that takes page markup gets a text that
// never changes, or a text node: message: document.createTextNode(`Operation ${name} created`)
// The test finds these places itself. An exception needs a reason, and the test fails when it is no longer needed.
const exceptions = {
  "../components/core/CodeEditor.vue: highlight: _ctx.highlighter":
    "Prism puts colours around the parts of a command and keeps the command itself as text; plainText.test.js shows one",
  "../views/PluginView.vue: newElement.innerHTML = html":
    "The page of an older plugin is page code. This server sends it, for a plugin that is installed there",
};

// The libraries of the pages that can write page markup, and why their places are found or need no search
const libraries = {
  "@fortawesome/fontawesome-svg-core": "draws the icons that main.js gives it",
  "bulma-toast": "findMarkup.js finds the words of each pop-up",
  echarts: "writes names as text, findMarkup.js finds a formatter; plainText.test.js opens the charts",
  "floating-vue": "writes a tooltip as text, findMarkup.js finds the option html; plainText.test.js opens the tooltips",
  prismjs: "CodeEditor.vue only asks for the coloured text",
  vue: "findMarkup.js finds v-html and innerHTML",
  "vue-prism-editor": "writes what the option highlight gives back, findMarkup.js finds it",
};

// Pages of plugins are in their own repositories
const files = Object.entries(
  import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**"], { query: "?raw", import: "default", eager: true })
);
const places = files.flatMap(([file, source]) => findMarkup(file, source).map(({ code, isPlain }) => ({ name: `${file}: ${code}`, isPlain })));

test("the places that take page markup are found", () => {
  expect(files.length).toBeGreaterThanOrEqual(92);
  // 19 when some pages still wrote the pop-up of a failed change themselves, instead of showError
  expect(places.length).toBeGreaterThanOrEqual(17);
});

test("a place that takes page markup gets only fixed text or a text node", () => {
  const changing = places.filter(({ isPlain }) => !isPlain).map(({ name }) => name);
  expect(changing.sort()).toEqual(Object.keys(exceptions).sort());
});

test("the libraries that can write page markup are known", () => {
  const imports = files.flatMap(([, source]) => [...source.matchAll(/(?:from|import)[\s(]*["']((?:@[\w.-]+\/)?[\w.-]+)/g)]).map(([, name]) => name);
  const packages = [...new Set(imports)].filter((name) => !name.startsWith("."));
  const writes = /\.(inner|outer)HTML\s*\+?=[^=]|innerHTML["']?\s*:|["']innerHTML["']|insertAdjacentHTML|createContextualFragment|document\.write\(/;
  const canWrite = (name) => {
    const folder = join("node_modules", name);
    const scripts = readdirSync(folder, { recursive: true }).filter((file) => /\.[cm]?js$/.test(file) && !file.includes("node_modules"));
    return scripts.some((file) => writes.test(readFileSync(join(folder, file), "utf8")));
  };
  expect(packages.length).toBeGreaterThan(12);
  expect(packages.filter(canWrite).sort()).toEqual(Object.keys(libraries).sort());
}, 60000);

const withPopup = (line, name = "{ toast }") => `import ${name} from "bulma-toast"; ${line}`;
const page = (template, script = "") => `<script setup>\n${script}\n</script>\n<template lang="pug">\n${template}\n</template>`;
const importPopup = (line, name) => page(line, withPopup("", name));

// What somebody could add tomorrow
test.each([
  ["a pop-up with a name", "new.js", withPopup("toast({ message: `Hello ${name}` })")],
  ["a pop-up under another name", "new.js", withPopup("show({ message: name })", "{ toast as show }")],
  ["a pop-up of the whole library", "new.js", withPopup("popups.toast({ message: name })", "* as popups")],
  ["a pop-up whose words are elsewhere", "new.js", withPopup("toast(settings)")],
  ["a pop-up that takes over other settings", "new.js", withPopup("toast({ message: 'Hello', ...settings })")],
  ["a pop-up that is given away", "new.js", withPopup("showLater(toast)")],
  ["a pop-up in a component", "New.vue", `<script setup>\n${withPopup("toast({ message: props.name })")}\n</script>`],
  ["a pop-up in the other script of a component", "New.vue", `<script>\n${withPopup("")}\n</script>\n<script setup>\ntoast({ message: props.name });\n</script>`],
  ["a pop-up in a template", "New.vue", importPopup('tr(v-for="file in files" @click="toast({ message: file.name })")')],
  ["a pop-up in a template under another name", "New.vue", importPopup('p(@click="show({ message: name })")', "{ toast as show }")],
  ["a pop-up in a template of the whole library", "New.vue", importPopup('p(@click="popups.toast({ message: name })")', "* as popups")],
  ["a pop-up that a template gives away", "New.vue", importPopup('OtherPart(:show="toast")')],
  ["a pop-up that names its words twice", "new.js", withPopup("toast({ message: 'Hello', message: name })")],
  ["a pop-up with a changing option", "new.js", withPopup("toast({ message: 'Hello', [option]: name })")],
  ["a pop-up that is loaded later", "new.js", 'const { toast } = await import("bulma-toast"); toast({ message: name });'],
  ["a pop-up that is loaded with require", "new.js", 'require("bulma-toast").toast({ message: name })'],
  ["a pop-up that is handed on", "new.js", 'export { toast } from "bulma-toast"'],
  ["a library of pop-ups that is handed on", "new.js", 'export * from "bulma-toast"'],
  ["v-html", "New.vue", page('p(v-html="name")')],
  ["a bound innerHTML", "New.vue", page('p(:innerHTML="name")')],
  ["a bound innerHTML with .prop", "New.vue", page('p(:innerHTML.prop="name")')],
  ["a bound innerHTML with a dot", "New.vue", page('p(.innerHTML="name")')],
  ["a frame with its own page and .attr", "New.vue", page('iframe(:srcdoc.attr="name")')],
  ["a tooltip with markup", "New.vue", page('p(v-tooltip="{ content: name, html: true }")')],
  ["a frame with its own page", "New.vue", page('iframe(:srcdoc="name")')],
  ["a chart with its own tooltip", "new.js", "chart.setOption({ tooltip: { formatter: (item) => item.name } })"],
  ["markup of an element", "new.js", "element.innerHTML += name"],
  ["markup next to an element", "new.js", "element.insertAdjacentHTML('beforeend', name)"],
  ["markup next to an element that may be missing", "new.js", "element?.insertAdjacentHTML('beforeend', name)"],
  ["markup in an attribute", "new.js", "frame.setAttribute('srcdoc', name)"],
  ["markup in an attribute with a namespace", "new.js", "frame.setAttributeNS(null, 'srcdoc', name)"],
  ["markup in all tooltips", "new.js", "options.themes.tooltip.html = true"],
])("%s is found", (_, file, source) => {
  expect(findMarkup(file, source).map(({ isPlain }) => isPlain)).toContain(false);
});

test.each([
  ["a pop-up with fixed words", "new.js", withPopup("toast({ message: isNew ? 'Saved' : `Changed`, duration: 2000 })")],
  ["a pop-up with a text node", "new.js", withPopup("toast({ message: document.createTextNode(`Hello ${name}`) })")],
  ["a pop-up in a template with fixed words", "New.vue", importPopup(`p(@click="toast({ message: 'Saved' })")`)],
  ["a word of a template that is not a pop-up", "New.vue", page('p(@click="toast({ message: name })")')],
  ["an empty element", "new.js", "element.innerHTML = ''"],
  ["a text in a page", "New.vue", page('p(v-text="name" v-tooltip="name") {{ name }}')],
])("%s is accepted", (_, file, source) => {
  expect(findMarkup(file, source).map(({ isPlain }) => isPlain)).not.toContain(false);
});
