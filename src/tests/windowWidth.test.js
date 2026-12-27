import { parse } from "vue/compiler-sfc";

// The output of a command can have lines of any length. A window that grows with them takes its buttons off the screen. So no
// window may get wider than the screen. The test browser cannot measure that, so this reads the styles. It finds the windows
// of magma, and those of the plugins next to it, itself.

const sources = import.meta.glob(["../**/*.vue", "!../plugins/**", "../../../*/gui/**/*.vue"], { query: "?raw", import: "default", eager: true });
const styles = import.meta.glob("../assets/css/*.css", { query: "?raw", import: "default", eager: true });
const isWindow = (source) => /[."' ]modal-card(?![-\w])/.test(parse(source).descriptor.template?.content ?? "");
const windows = Object.entries(sources).filter(([, source]) => isWindow(source));

// What the styles say about the width of a window, also for some screens only
function findWidths(...codes) {
  const element = document.createElement("style");
  element.textContent = codes.join("\n");
  document.head.append(element);
  const read = (rules) => [...rules].flatMap((rule) => (rule.cssRules ? read(rule.cssRules) : rule));
  const rules = read(element.sheet.cssRules).filter(({ selectorText }) => /\.modal-card(?![-\w])[^\s>+~]*(,|$)/.test(selectorText));
  element.remove();
  return ["max-width", "min-width"].map((name) => rules.map(({ style }) => style.getPropertyValue(name)).filter(Boolean));
}
const readStyles = (source) => parse(source).descriptor.styles.map(({ content }) => content);

test("every window is found", () => {
  // As many as today. Lower it only with a reason.
  expect(windows.filter(([file]) => !file.startsWith("../../../")).length).toBeGreaterThanOrEqual(21);
  // The other kind of window. Before one is used, the styles below have to be read for it too.
  expect(Object.keys(sources).filter((file) => /modal-content(?![-\w])/.test(sources[file]))).toEqual([]);
});

test("a window is never wider than the screen", () => {
  expect(findWidths(...Object.values(styles), ...readStyles(sources["../App.vue"]))).toEqual([["calc(100vw - 2 * var(--size-edge))"], []]);
});

// Its own style counts more than the one for all windows
test.each(windows)("%s does not let its window grow", (_, source) => {
  const [most, least] = findWidths(...readStyles(source));
  expect(most.filter((width) => width !== "100%")).toEqual([]);
  expect(least).toEqual([]);
  expect(source).not.toMatch(/modal-card\([^)]*style=/);
});
