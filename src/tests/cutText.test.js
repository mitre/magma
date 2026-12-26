import pug from "pug";
import { parse } from "vue/compiler-sfc";

// A text that ends in "…" where its room ends must keep some room. In a row that does not wrap, the parts beside it can take all
// of it, and then nothing of the text is left. The test browser cannot measure that, so this reads the styles. It finds the
// texts that can be cut itself, in every component.

const sources = Object.entries(import.meta.glob(["../**/*.vue", "!../plugins/**"], { query: "?raw", import: "default", eager: true }));
const styles = Object.values(import.meta.glob("../assets/css/*.css", { query: "?raw", import: "default", eager: true }));

function findCut(source) {
  const { template, styles: own } = parse(source).descriptor;
  const page = document.createElement("div");
  page.innerHTML = template.lang === "pug" ? pug.render(template.content, { doctype: "html" }) : template.content;
  // A <template> has no element on the page, so a style for "ul > li" also counts for an li inside of one
  for (let part = page.querySelector("template"); part; part = page.querySelector("template")) part.replaceWith(part.content);
  const sheet = document.createElement("style");
  sheet.textContent = [...styles, ...own.map(({ content }) => content)].join("\n");
  document.body.append(sheet, page);
  const cut = [...page.querySelectorAll("*")].filter((element) => getComputedStyle(element).textOverflow === "ellipsis").map((element) => {
    const parent = getComputedStyle(element.parentElement);
    const { minWidth, flexShrink } = getComputedStyle(element);
    const isRow = /flex$/.test(parent.display) && !parent.flexDirection.startsWith("column");
    const keepsRoom = !isRow || parent.flexWrap === "wrap" || parseFloat(minWidth) > 0 || flexShrink === "0";
    return { name: element.className || element.localName, keepsRoom };
  });
  sheet.remove();
  page.remove();
  return cut;
}

test("a text that can be cut keeps room for its start", () => {
  const cut = sources.flatMap(([file, source]) => findCut(source).map((text) => ({ ...text, file })));
  // As many as today. Lower it only with a reason.
  expect(sources.length).toBeGreaterThanOrEqual(73);
  expect(cut.length).toBeGreaterThanOrEqual(4);
  expect(cut.filter(({ keepsRoom }) => !keepsRoom)).toEqual([]);
}, 60000);

// What somebody could add tomorrow
const row = (style, text) => `<template lang="pug">\n.rows\n    template(v-if="text")\n        .row\n            template(v-if="text")\n                span.text {{ text }}\n            span and more\n</template>
<style scoped>\n.rows > .row { display: flex; ${style} }\n.row > .text { overflow: hidden; text-overflow: ellipsis; ${text} }\n</style>`;
test.each([
  ["a row", "", "", false],
  ["a row, room of its own", "", "min-width: 5rem;", true],
  ["a row that wraps", "flex-wrap: wrap;", "", true],
  ["a column", "flex-direction: column;", "", true],
])("%s", (_, style, text, expected) => {
  expect(findCut(row(style, text))).toEqual([{ name: "text", keepsRoom: expected }]);
});
