import { vi } from "vitest";

import { explore, prepare, STEP_VALUE, SYSTEMS, views } from "./explore";
import { getSystemName, nameSystems } from "@/utils/abilityUtil";

// The server says darwin, the pages say macOS. Nobody should have to know both.
// The server of this test uses its own names everywhere. The test reads what every view shows.

// Texts that are drawn, or that come and go with the time
const { otherTexts } = vi.hoisted(() => ({ otherTexts: [] }));
vi.mock("echarts", () => {
  const setOption = (option) => JSON.stringify(option, (_, value) => {
    if (typeof value === "string") otherTexts.push(value);
    return value;
  });
  return { init: () => ({ showLoading() {}, hideLoading() {}, resize() {}, setOption }) };
});
vi.mock("bulma-toast", () => ({ toast: ({ message }) => otherTexts.push(message.textContent ?? message) }));

const files = Object.keys(import.meta.glob(["../components/**/*.vue", "../views/*.vue"]));

// Commands and values are not the words of the page
const NOT_WORDS = ["PRE", "CODE", "TEXTAREA", "SCRIPT", "STYLE"];
const SPOKEN = ["aria-label", "title", "placeholder", "alt", "data-tooltip"];

function readScreen(node = document.body) {
  if (node.nodeType === Node.TEXT_NODE) return node.data.trim() ? [node.data.trim()] : [];
  if (node.nodeType !== Node.ELEMENT_NODE || NOT_WORDS.includes(node.tagName)) return [];
  const spoken = SPOKEN.filter((name) => node.hasAttribute(name)).map((name) => node.getAttribute(name));
  return [...spoken, ...[...node.childNodes].flatMap((child) => readScreen(child))];
}

async function readView(view, order) {
  const screens = [];
  let hasStepValues = false;
  otherTexts.length = 0;
  const shown = await explore(view, () => {
    screens.push([...readScreen(), ...otherTexts]);
    hasStepValues ||= document.body.textContent.includes(STEP_VALUE);
  }, order);
  return { screens, shown, hasStepValues };
}

describe("every view", () => {
  const found = {};

  beforeAll(async () => {
    prepare();
    for (const [file, view] of Object.entries(views)) found[file] = await readView(view, SYSTEMS);
  }, 200000);
  afterAll(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // Lines of all screens that have one of the words, but not as a part of a path or of the name of a fact
  function linesWith(words) {
    const pattern = new RegExp(`(?<![\\w./-])(${words.join("|")})(?![\\w/-]|\\.\\w)`);
    return Object.entries(found).flatMap(([file, { screens }]) => (
      [...new Set(screens.flat())].filter((text) => pattern.test(text)).map((text) => `${file}: ${text}`)
    ));
  }

  test("is really looked at, with all of its parts", () => {
    const shown = Object.values(found).flatMap((view) => [...view.shown]);
    expect(files.length).toBeGreaterThan(50);
    // The words of this one come from the page that asks, and explore() does not press Escape
    const asks = "../components/core/ConfirmModal.vue";
    expect(files).toContain(asks);
    expect(files.filter((file) => file !== asks && !shown.some((path) => path?.endsWith(file.slice(2))))).toEqual([]);
  });

  test("shows the readable names of the systems, not those of the server", () => {
    const withOwnName = SYSTEMS.filter((system) => getSystemName(system) !== system);
    expect(linesWith(withOwnName)).toEqual([]);
    expect(withOwnName).toEqual(SYSTEMS);
    // Agents, abilities, profiles, results, the graph and the chart
    expect(linesWith(SYSTEMS.map(getSystemName)).length).toBeGreaterThan(30);
  });

  test("lists the systems of a step in the same order, whatever the order on the server", async () => {
    prepare();
    const withStepValues = Object.keys(found).filter((file) => found[file].hasStepValues);
    expect(withStepValues).not.toEqual([]);
    for (const file of withStepValues) {
      const { screens } = await readView(views[file], [...SYSTEMS].reverse());
      const index = screens.findIndex((screen, i) => JSON.stringify(screen) !== JSON.stringify(found[file].screens[i]));
      expect(screens[index]).toEqual(found[file].screens[index]);
    }
  }, 60000);
});

test.each([
  ["The step has no value for demo.zone on darwin", "The step has no value for demo.zone on macOS"],
  ["The ability has no command for windows.", "The ability has no command for Windows."],
  ["Needs darwin or linux", "Needs macOS or Linux"],
  // Facts, values and paths can have the name of a system
  ["The step has no value for darwin, linux on windows", "The step has no value for darwin, linux on Windows"],
  ["No value for windows.path, darwin", "No value for windows.path, darwin"],
  ["All values for linux are blocked by a rule", "All values for linux are blocked by a rule"],
  ["See /opt/linux/readme and constructor", "See /opt/linux/readme and constructor"],
])("only names of systems change in a sentence of the server: %s", (sentence, readable) => {
  expect(nameSystems(sentence)).toBe(readable);
});
