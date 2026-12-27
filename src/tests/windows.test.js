import axe from "axe-core";
import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";

import { explore, fileOf, isChange, prepare, views } from "./explore";
import { findRule, readRules } from "./styleRules";

// A person without a mouse, or who cannot see the page, can use every window and every button. The test finds the pages, their
// windows and everything that takes a click itself.
// The pop-ups come from a library
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

// Two parts can have the same name. Then their folders tell them apart.
const parts = Object.keys(import.meta.glob("../**/*.vue"));
const nameOf = (file) => {
  const [folder, name] = file.replace(".vue", "").split("/").slice(-2);
  return parts.filter((part) => part.endsWith(`/${name}.vue`)).length > 1 ? `${folder}/${name}` : name;
};
const partOf = (element, file) => nameOf(fileOf(element) ?? file);
const refuse = (method, url) => (isChange(method, url) ? new Error("refused") : undefined);
const findWindows = () => [...document.body.querySelectorAll(".modal.is-active")];
async function pressEscape() {
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await flushPromises();
}

const NO_WINDOW = "is not called a window";
const NO_NAME = "has no name";
const NO_FOCUS = "does not take the keyboard";
const NO_ESCAPE = "stays open on Escape";
const NO_RETURN = "does not give the keyboard back";
const NO_REST = "opens a pop-up when it gives the keyboard back";

const { rules } = readRules(["display"]);
const popups = new Set();
// Whether a pop-up around a button is open because the button has the keyboard. The test browser knows no such state in its
// styles, so the parts around the button get the word for it that readRules() has written into the rules.
function isPopupOpen(button) {
  const popup = button.closest(".dropdown");
  if (!popup) return false;
  popups.add(fileOf(popup));
  // One of the library knows it itself
  const own = popup.querySelector(".v-popper");
  if (own) return own.__vueParentComponent.props.shown;
  popup.setAttribute("data-state", "focus");
  const { value } = findRule(rules, popup.querySelector(".dropdown-menu"), "display");
  popup.removeAttribute("data-state");
  return value !== "none";
}

// What is wrong with each window
const windows = new Map();
// What takes the keyboard away with it
const losing = new Set();
test.each(Object.keys(views))("the windows of %s are opened", async (file) => {
  let open = [];
  // Each element of an open window, with its window
  let holders = new Map();
  const onAction = async (repeat, element) => {
    if (findWindows().includes(holders.get(element)) && document.activeElement === document.body) losing.add(`${partOf(element, file)}: ${describeElement(element)}`);
    for (const window of findWindows().filter((window) => !open.includes(window))) {
      const part = partOf(window, file);
      const faults = windows.get(part) ?? new Set();
      windows.set(part, faults);
      const card = window.querySelector("[role=dialog], [role=alertdialog]");
      if (card?.getAttribute("aria-modal") !== "true") faults.add(NO_WINDOW);
      const name = card?.getAttribute("aria-label") ?? document.getElementById(card?.getAttribute("aria-labelledby"))?.textContent;
      if (!name?.trim()) faults.add(NO_NAME);
      if (!window.contains(document.activeElement)) faults.add(NO_FOCUS);
      await pressEscape();
      if (findWindows().includes(window)) {
        faults.add(NO_ESCAPE);
        continue;
      }
      // Once more, now from the button that a person presses
      element.focus();
      if (document.activeElement !== element) continue;
      await repeat();
      await pressEscape();
      if (document.activeElement !== element) faults.add(NO_RETURN);
      else if (isPopupOpen(element)) faults.add(NO_REST);
      await repeat();
    }
    open = findWindows();
    holders = new Map(open.flatMap((window) => [...window.querySelectorAll("*")].map((part) => [part, window])));
  };
  for (const isFromTheEnd of [false, true]) await explore(views[file], () => {}, undefined, { refuse, onAction, isFromTheEnd, isFocused: true });
}, 300000);

test("every window can be used with the keyboard and a screen reader", () => {
  const faulty = Object.fromEntries([...windows].filter(([, faults]) => faults.size).map(([part, faults]) => [part, [...faults]]));
  // useDialog() in dialog.js does most of what a new window needs
  expect(faulty).toEqual({});
  // This button is older than the test. Its entry has to go when it is repaired.
  expect([...losing].sort()).toEqual(["CreateEditAbility: button.delete-btn"]);
  // As many as today. Lower it only with a reason.
  expect(windows.size).toBeGreaterThanOrEqual(20);
  expect(popups.size).toBeGreaterThanOrEqual(1);
});

// Each control by its part and its looks
const CONTROLS = "a[href], button, input, select, textarea";
const REACHABLE = `${CONTROLS}, summary, label, option, [tabindex]`;
const NAMES = ["aria-command-name", "aria-input-field-name", "aria-toggle-field-name", "button-name", "input-button-name", "label", "link-name", "select-name"];
const describeElement = (element) => [element.localName, ...[...element.classList].filter((name) => !/^(is-|m[lrtbxy]?-|p[lrtbxy]?-|button$|input$|icon$)|--/.test(name))].join(".");
// Vue keeps its handlers under this name
const getHandlers = (element) => element[Object.getOwnPropertySymbols(element).find(({ description }) => description === "_vei")];

// The controls below are older than this test. An entry has to go when its control is repaired.
const older = {
  nameless: [
    "AbilitiesView: select", "AddPotentialLinkModal: select", "AgentDetailsModal: input", "AgentDetailsModal: select",
    "AgentsView: button.delete", "CodeEditor: textarea.prism-editor__textarea", "CreateEditAbility: button.delete-btn",
    "CreateEditAbility: input", "CreateEditAbility: select", "CreateEditAbility: select.select",
    "CreateEditAbility: textarea.textarea", "CreateModal: input", "CreateModal: select", "CreateScheduleModal: input",
    "CreateScheduleModal: select", "DeployModal: input", "DeployModal: select",
    "FactSourcesView: button", "FactSourcesView: input", "FactSourcesView: select.has-text-centered", "FactTable: button",
    "Graph: button", "ManualCommand: select", "Navigation: button", "OperationsView: select",
    "OperationsView: select.has-text-centered", "PayloadsView: button.delete",
    "RelationshipTable: button", "RuleTable: button", "SettingsView: button", "SettingsView: input",
    "agents/DetailsModal: input", "agents/DetailsModal: select",
  ],
  // The graph is the one of explore.js
  mouseOnly: ["Graph: i"],
};

test("everything that takes a click has a name and can be reached with the keyboard", async () => {
  const found = { nameless: new Set(), mouseOnly: new Set() };
  let count = 0;
  for (const [file, view] of Object.entries(views)) {
    const kinds = new Set();
    const isNew = (element) => {
      const kind = `${partOf(element, file)} ${element.cloneNode().outerHTML.replace(/ (id|for|value|data-tooltip)="[^"]*"/g, "")}`;
      if (kinds.has(kind)) return false;
      kinds.add(kind);
      return true;
    };
    const look = async () => {
      const controls = [...document.body.querySelectorAll("*")].filter((element) => (element.matches(CONTROLS) || getHandlers(element)?.onClick) && isNew(element));
      count += controls.length;
      const name = (element) => `${partOf(element, file)}: ${describeElement(element)}`;
      // A click on the background closes a window, and so do its buttons. A pop-up has one, too, that is never shown here. A row can
      // have a button that does the same.
      controls.filter((element) => !element.matches(`${REACHABLE}, .modal-background, .v-popper__backdrop`) && !element.querySelector(REACHABLE)).forEach((element) => found.mouseOnly.add(name(element)));
      const named = controls.filter((element) => element.matches(CONTROLS));
      if (!named.length) return;
      const { violations } = await axe.run({ include: named }, { runOnly: NAMES, elementRef: true });
      violations.flatMap(({ nodes }) => nodes).filter(({ element }) => named.includes(element)).forEach(({ element }) => found.nameless.add(name(element)));
    };
    await explore(view, look, undefined, { refuse });
  }
  expect([...found.nameless].sort()).toEqual(older.nameless);
  expect([...found.mouseOnly].sort()).toEqual(older.mouseOnly);
  // As many as today. Lower it only with a reason.
  expect(count).toBeGreaterThanOrEqual(300);
}, 600000);
