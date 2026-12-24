import { vi } from "vitest";

import { explore, prepare, views } from "./explore";
import { findRule, readRules } from "./styleRules";

// White text on the light grey that browsers give to a button cannot be read, and neither can dark text on a dark page.
// The test finds every button and every list in all views, and works out their colours from the style sheets, also with
// the mouse or the keyboard on them.

// The least contrast for text, from the accessibility guidelines (WCAG 2.1, 1.4.3)
const LEAST_CONTRAST = 4.5;
const PLACES = "button, .button, .dropdown, .dropdown-item, .select";
const STATES = { "at rest": [], "with the mouse": ["hover"], "with the keyboard": ["focus"], "with both": ["hover", "focus"] };
const BROWSER_BUTTON = { color: "black", "background-color": "#efefef" };
const PAGE = { color: "white", "background-color": "black" };

const EXCEPTIONS = {
  ".button.is-success": "The green of the theme is on many pages, and another green is a decision about the design",
  ".button.is-danger.is-outlined": "The red of the theme is on many pages, and another red is a decision about the design",
};

const { rules: colours, names } = readRules(["color", "background-color", "background"]);
const rules = colours.map((rule) => ({ ...rule, name: rule.name.replace(/^background$/, "background-color"), value: rule.value.replace("none", "transparent") }));

// [red, green, blue, how opaque]
function toNumbers(colour) {
  if (colour === "transparent") return [0, 0, 0, 0];
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.color = colour;
  const numbers = probe.style.color && getComputedStyle(probe).color.match(/[\d.]+/g)?.map(Number);
  probe.remove();
  if (!numbers) throw new Error(`Unknown colour: ${colour}`);
  return [...numbers, 1].slice(0, 4);
}
const mix = (top, under) => under.map((value, i) => (i < 3 ? top[i] * top[3] + value * (1 - top[3]) : 1));

function getColour(element, name) {
  if (element === document.body) return toNumbers(PAGE[name]);
  const rule = findRule(rules, element, name);
  const value = (element.style?.getPropertyValue(name) || rule?.value || (element.tagName === "BUTTON" && BROWSER_BUTTON[name]) || "")
    .replace(/var\((--[\w-]+)\)/, (_, variable) => names[variable]);
  if (name === "color") return !value || value === "inherit" ? getColour(element.parentElement, name) : toNumbers(value);
  const colour = toNumbers(value || "transparent");
  return colour[3] === 1 ? colour : mix(colour, getColour(element.parentElement, name));
}

function getContrast(element) {
  const back = getColour(element, "background-color");
  const [dark, light] = [mix(getColour(element, "color"), back), back].map((colour) => {
    const [red, green, blue] = colour.map((value) => value / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  }).sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

// The states in which the text of an element cannot be read
function findUnreadable(element) {
  const target = element.closest("button, .button, .dropdown-item, select") ?? element;
  const parents = [];
  for (let parent = target.parentElement; parent; parent = parent.parentElement) parents.push(parent);
  const unreadable = Object.entries(STATES).filter(([, state]) => {
    target.setAttribute("data-state", state.join(" "));
    parents.forEach((parent) => parent.setAttribute("data-state", state.filter((word) => word === "hover").join()));
    return getContrast(element) < LEAST_CONTRAST;
  });
  [target, ...parents].forEach((other) => other.removeAttribute("data-state"));
  return unreadable.map(([state]) => state);
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const hasText = (element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.trim());

test.each([
  ["a button that opens a list", '<div class="dropdown-trigger"><button class="button">Profile</button></div>'],
  ["a name in a list that is a button", '<div class="dropdown-content"><button class="dropdown-item">Profile</button></div>'],
])("%s can be read in every state", (_, html) => {
  document.body.innerHTML = html;
  expect(findUnreadable(document.querySelector("button"))).toEqual([]);
});

test("every button and every list in all views can be read in every state", async () => {
  prepare();
  const unreadable = { "no exception": [] };
  // Elements that look alike are measured once
  const looks = new Set();
  const lists = new Set();
  for (const [file, view] of Object.entries(views)) {
    await explore(view, () => {
      const known = new Map([[null, ""]]);
      const getLook = (element) => {
        if (!known.has(element)) known.set(element, `${getLook(element.parentElement)}>${element.cloneNode().outerHTML.replace(/ (id|for|value|aria-[a-z]+|data-tooltip|title)="[^"]*"/g, "")}`);
        return known.get(element);
      };
      new Set([...document.querySelectorAll(PLACES)].flatMap((place) => [place, ...place.querySelectorAll("*")])).forEach((element) => {
        if (!hasText(element) || element.closest(":disabled") || looks.has(getLook(element))) return;
        looks.add(getLook(element));
        if (element.closest(".dropdown-item")) lists.add(getLook(element));
        const states = findUnreadable(element);
        const exception = Object.keys(EXCEPTIONS).find((selector) => element.closest(selector)) ?? "no exception";
        if (states.length) (unreadable[exception] ??= []).push(`${file}: ${element.textContent.trim()} <${element.tagName} ${element.className}> ${states.join(", ")}`);
      });
    });
  }
  const { "no exception": faults, ...excused } = unreadable;
  expect(faults).toEqual([]);
  // An exception that nobody needs any more has to go
  expect(Object.keys(excused).sort()).toEqual(Object.keys(EXCEPTIONS).sort());
  expect(looks.size).toBeGreaterThan(150);
  expect(lists.size).toBeGreaterThan(5);
}, 200000);
