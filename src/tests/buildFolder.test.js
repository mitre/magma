// @vitest-environment node
import { readdirSync } from "node:fs";

import config from "../../vite.config.js";
import pluginView from "@/views/PluginView.vue?raw";

// The build leaves out what `external` names. It is asked about the whole path of each file too, so a rule that is too wide
// also leaves out the pages themselves, when a folder above them has a name that the rule looks for.

const rules = config.build.rollupOptions.external;
const isLeftOut = (id) => rules.some((rule) => rule.test(id));
const files = readdirSync("src", { recursive: true }).filter((file) => /\.(vue|js|css)$/.test(file) && !/^(plugins|tests)\//.test(file));

test("the pages are built in a folder of any name", () => {
  // As many as today. Lower it only with a reason.
  expect(files.length).toBeGreaterThanOrEqual(100);
  const words = [...new Set(rules.flatMap(({ source }) => source.match(/[a-z]+/gi)))];
  expect(words).toContain("gui");
  const folders = [...words, ...words.map((word) => `my-${word}-2`), words.join("/")].map((name) => `/home/${name}/plugins/magma`);
  const paths = folders.flatMap((folder) => ["index.html", ...files.map((file) => `src/${file}`)].map((file) => `${folder}/${file}`));
  expect(paths.filter(isLeftOut)).toEqual([]);
});

test("the pages that only the development server takes from the folders of the plugins are left out", () => {
  const [, start, end] = pluginView.match(/import\.meta\.glob\("([^"*]+)\*\*([^"*]+)\*\.vue"\);/);
  const pages = ["one", "one/two"].map((folder) => `${start}${folder}${end}one.vue`);
  expect(pages.filter((page) => !isLeftOut(page))).toEqual([]);
});
