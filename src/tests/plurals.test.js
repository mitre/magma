import { vi } from "vitest";

import { addSecond, explore, prepare, views } from "./explore";

// "0 agents", "1 agent", "2 agents": the words after 0 are those after 2. The test opens each view with none, one and two of
// everything, and does all that a person can do there. It finds the texts with a number in them itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

const AMOUNTS = {
  none: (path, data) => (Array.isArray(data) ? [] : data),
  one: (path, data) => (Array.isArray(data) ? data.slice(-1) : data),
  two: (path, data) => (Array.isArray(data) ? addSecond(path, data.slice(-2)) : data),
};

// The words around the one number of each text on the screen, by the number: { 0: words, 1: words, more: words }
function collectWords(words) {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent.trim().replace(/\s+/g, " ");
    const [number, ...others] = text.match(/\b\d+\b(?= [a-z])/gi) ?? [];
    if (number && !others.length) words[number < 2 ? Number(number) : "more"].add(text.replace(number, "#"));
  }
}

let count = 0;
test.each(Object.keys(views))("%s writes 0 with the plural", async (name) => {
  const words = { 0: new Set(), 1: new Set(), more: new Set() };
  for (const answer of Object.values(AMOUNTS)) await explore(views[name], () => collectWords(words), undefined, { answer });
  count += [...words[0]].filter((text) => words.more.has(text)).length;
  // "# agent" or "# ability", where 2 has "# agents" or "# abilities"
  const hasPlural = (text) => !words.more.has(text) && [...words.more].some((other) => other.startsWith(text.slice(0, -1)));
  expect([...words[0]].filter((text) => words[1].has(text) && hasPlural(text))).toEqual([]);
}, 300000);

test("the texts with 0 were found", () => {
  // As many as today. Lower it only with a reason.
  expect(count).toBeGreaterThanOrEqual(7);
});
