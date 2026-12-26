import axe from "axe-core";
import { createTestingPinia } from "@pinia/testing";
import { flushPromises, mount } from "@vue/test-utils";
import { onTestFinished, vi } from "vitest";
import { useId } from "vue";

import { useOperationStore } from "@/stores/operationStore";
import { LINK_STATUSES } from "@/utils/operationUtil";
import { MAX_WITHOUT_SEARCH } from "@/utils/utils";
import OperationsView from "@/views/OperationsView.vue";
import operationAnswer from "./fixtures/operationAnswer.json";
import { orderRules, rules } from "./styleRules";

// The bar above the table of commands offers what the table shows, whatever that is, and a choice leaves exactly its rows. The
// tests find the fields and the values in the bar, and compare with the cells of the whole table, as a person would count them.

// An agent can report a status that core has no name for
const OWN_STATUSES = [2, 127, -9];
const STATUSES = [...Object.keys(LINK_STATUSES).map(Number), ...OWN_STATUSES];
const NO_VALUE = "(none)";

const makeLink = (index, { ability, ...other } = {}) => ({
  ...structuredClone(operationAnswer.chain[0]), id: `l-${index}`, unique: `l-${index}`, status: 0, paw: "paw-0", host: "host-0", ...other,
  ability: { ...operationAnswer.chain[0].ability, name: "ability 0", tactic: "tactic-0", ...ability },
});
// Each field changes with another step, so that all of them differ. Some commands have no tactic, some no host.
const makeLinks = (count) => Array.from({ length: count }, (_, index) => makeLink(index, {
  status: STATUSES[index % STATUSES.length], paw: `paw-${index % 5}`, host: [null, "host-1", "host-2"][index % 3],
  ability: { name: `ability ${index % 4}`, tactic: ["", "tactic-1"][index % 2] },
}));

// The ways in which code can move a page. The test browser has nothing to move, so it only notes each use.
const moves = vi.fn();
for (const target of [window, Element.prototype]) {
  ["scroll", "scrollTo", "scrollBy", "scrollIntoView"].forEach((name) => { target[name] = () => moves(name); });
}
["scrollTop", "scrollLeft"].forEach((name) => Object.defineProperty(Element.prototype, name, { get: () => 0, set: () => moves(name) }));
const { focus } = HTMLElement.prototype;
HTMLElement.prototype.focus = function (options) {
  if (!options?.preventScroll) moves("focus");
  focus.call(this, options);
};

// Many steps with a real page, which takes long while the computer is busy
const LONG = 120000;

// The results have ids that the page gives out one after the other
const Results = { setup: () => ({ id: useId() }), template: '<i class="results" :id="id" />' };

let store;
let page;
async function setLinks(chain, id = "op-1") {
  moves.mockClear();
  store.operations = { ...store.operations, [id]: { ...structuredClone(operationAnswer), id, name: id, state: "running", chain } };
  await flushPromises();
  // The page stays where it is, whatever arrives
  expect(moves.mock.calls).toEqual([]);
}
async function openPage(links) {
  // Each test begins with stores that remember nothing of the test before
  const pinia = createTestingPinia({ createSpy: vi.fn });
  store = useOperationStore();
  store.operations = {};
  await setLinks(links);
  store.selectedOperationID = "op-1";
  page = mount(OperationsView, { attachTo: document.body, global: { plugins: [pinia], stubs: { Graph: true, OperationResults: Results } } });
  await flushPromises();
}
afterEach(() => {
  page?.unmount();
  page = null;
  store.selectedOperationID = "";
});

const find = (selector) => document.querySelector(selector);
const textOf = (element) => element.textContent.trim();
const getBar = () => find("[aria-label='Filter the commands']");
const getButtons = () => [...(getBar()?.querySelectorAll("[aria-expanded]") ?? [])];
const nameOf = (button) => textOf(button.querySelector("span"));
const getButton = (name) => getButtons().find((button) => nameOf(button) === name);
const getFields = () => getButtons().map(nameOf);
const isOpen = (name) => getButton(name)?.getAttribute("aria-expanded") === "true";
// What a person clicks gets the keyboard, too, and stays where it is
async function click(element) {
  element.focus({ preventScroll: true });
  element.click();
  await flushPromises();
}
async function open(name) {
  if (!isOpen(name)) await click(getButton(name));
  return document.getElementById(getButton(name).getAttribute("aria-controls"));
}
const readList = (list) => [...list.querySelectorAll("label")].map((label) => {
  const box = label.querySelector("input");
  const [value, count] = [...label.querySelectorAll("span")].map(textOf);
  return { box, value, count: Number(count), isTicked: box.checked, isGrey: label.classList.contains("is-empty") };
});
async function tick(name, value) {
  const { box } = readList(await open(name)).find((item) => item.value === value);
  await click(box);
}
const clearAll = () => click([...getBar().querySelectorAll("button")].find((button) => textOf(button) === "Clear all"));
// Each row as { Status: "success", Ability: ... }, with the names of the bar. The heads of the columns begin with them.
function readTable(names) {
  const heads = [...document.querySelectorAll("#link-table th")].map(textOf);
  return [...document.querySelectorAll("#link-table tbody tr")].map((row) => (
    Object.fromEntries(names.map((name) => [name, textOf(row.cells[heads.findIndex((head) => head.startsWith(name))]) || NO_VALUE]))
  ));
}
const search = (list, text) => {
  const field = list.querySelector("[type=search]");
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return flushPromises();
};
const readCount = () => textOf(getBar().querySelector("[aria-live]"));

describe("what the table shows can be chosen", () => {
  test("every status has a name, also one that only the agent knows", async () => {
    await openPage(STATUSES.map((status, index) => makeLink(index, { status })));
    const shown = readTable(["Status"]).map(({ Status }) => Status);
    expect(shown).toEqual(STATUSES.map((status) => LINK_STATUSES[status] ?? "failed"));
    expect(readList(await open("Status")).map(({ value }) => value).sort()).toEqual([...new Set(shown)].sort());
  });

  test("each value alone, and with each value of each other field, leaves exactly its rows", async () => {
    await openPage(makeLinks(2 * STATUSES.length));
    const names = getFields();
    expect(names).toEqual(["Status", "Ability", "Tactic", "Agent", "Host"]);
    const all = readTable(names);
    const valuesOf = Object.fromEntries(names.map((name) => [name, [...new Set(all.map((row) => row[name]))]]));
    let tried = 0;
    async function check(...choices) {
      tried += 1;
      const fits = (row, others) => others.every(([name, value]) => row[name] === value);
      const left = all.filter((row) => fits(row, choices));
      expect(readTable(names), choices.join()).toEqual(left);
      expect(readCount()).toBe(`${left.length} of ${all.length} commands`);
      // The count of a value: how many of them there are with the choices in the other fields
      const [last] = choices.at(-1);
      const others = choices.filter(([name]) => name !== last);
      const items = readList(await open(last));
      expect(items.filter(({ count, isGrey }) => isGrey !== !count)).toEqual([]);
      const list = items.map(({ value, count, isTicked }) => [value, count, isTicked]);
      expect(list.map(([value]) => value).sort()).toEqual([...valuesOf[last]].sort());
      for (const [value, count, isTicked] of list) {
        expect([value, count, isTicked]).toEqual([value, all.filter((row) => fits(row, [...others, [last, value]])).length, choices.some(([name, chosen]) => name === last && chosen === value)]);
      }
    }
    for (const [index, name] of names.entries()) {
      for (const value of valuesOf[name]) {
        await tick(name, value);
        await check([name, value]);
        for (const other of names.slice(index + 1)) {
          for (const otherValue of valuesOf[other]) {
            await tick(other, otherValue);
            await check([name, value], [other, otherValue]);
            await tick(other, otherValue);
          }
        }
        await tick(name, value);
      }
    }
    expect(readTable(names)).toEqual(all);
    // As many as today. Lower it only with a reason.
    expect(tried).toBeGreaterThanOrEqual(205);
  }, LONG);

  test("two values of a field leave the rows of both, and the button tells how many are chosen", async () => {
    await openPage(makeLinks(12));
    const all = readTable(["Agent"]);
    for (const value of ["paw-1", "paw-3"]) await tick("Agent", value);
    expect(readTable(["Agent"])).toEqual(all.filter(({ Agent }) => ["paw-1", "paw-3"].includes(Agent)));
    expect([textOf(getButton("Agent")), getButton("Agent").getAttribute("aria-label")]).toEqual(["Agent2", "Agent, 2 chosen"]);
    const getColoured = () => getButtons().filter((button) => button.classList.contains("is-primary")).map(nameOf);
    expect(getColoured()).toEqual(["Agent"]);
    await clearAll();
    expect(readTable(["Agent"])).toEqual(all);
    expect([textOf(getButton("Agent")), getButton("Agent").getAttribute("aria-label")]).toEqual(["Agent", null]);
    expect(getColoured()).toEqual([]);
    expect(getBar().textContent).not.toContain("Clear all");
    // The button is gone, and the keyboard goes on in the bar
    expect(document.activeElement).toBe(getButtons()[0]);
  });
});

const show = (name) => click([...document.querySelectorAll("[aria-label=View] button")].find((button) => textOf(button) === name));

test("the bar stands above the commands and not above the results, and the choice stays", async () => {
  await openPage(makeLinks(4));
  await tick("Agent", "paw-1");
  await show("Results");
  expect(getBar()).toBeNull();
  await show("Commands");
  expect(readCount()).toBe("1 of 4 commands");
});

// Type: a part of the page gets another id because of what stands above it, and a page that was open for long differs from a new one
test("what comes after the bar has the same id however many fields the bar offers", async () => {
  const ids = {};
  const different = { status: 1, paw: "paw-1", host: "host-1", ability: { name: "ability 1", tactic: "tactic-1" } };
  // Two commands that differ in nothing, then in one thing more each time
  for (let index = 0; index <= Object.keys(different).length; index += 1) {
    await openPage([makeLink(0), makeLink(1, Object.fromEntries(Object.entries(different).slice(0, index)))]);
    const count = getButtons().length;
    await show("Results");
    ids[count] = find(".results").id;
    page.unmount();
  }
  // From no field to all of them
  expect(Object.keys(ids)).toEqual(["0", "1", "2", "3", "5"]);
  expect(new Set(Object.values(ids)).size, JSON.stringify(ids)).toBe(1);
  expect(Object.values(ids)[0]).not.toBe("");
});

// Type: two values become one because they look alike
test("values that differ only in capitals are two values", async () => {
  const change = [(text) => text.toLowerCase(), (text) => text.toUpperCase()];
  await openPage(change.map((write, index) => makeLink(index, {
    paw: write("Paw"), host: write("Host"), ability: { name: write("Ability"), tactic: write("Tactic") },
  })));
  const names = getFields();
  // Every field whose text comes from outside
  expect(names).toEqual(["Ability", "Tactic", "Agent", "Host"]);
  const all = readTable(names);
  for (const name of names) {
    expect(readList(await open(name)).map(({ value, count }) => [value, count]).sort()).toEqual(all.map((row) => [row[name], 1]).sort());
    for (const row of all) {
      await tick(name, row[name]);
      expect(readTable(names)).toEqual([row]);
      await tick(name, row[name]);
    }
  }
});

// Type: showing something in another order changes what is kept
test("the order of the table changes nothing in the operation", async () => {
  await openPage(makeLinks(12));
  const readKept = () => store.operations["op-1"].chain.map(({ id }) => id);
  const readShown = () => JSON.stringify(readTable(getFields()));
  const kept = readKept();
  const orders = new Set([readShown()]);
  const count = document.querySelectorAll("#link-table th div[style*=pointer]").length;
  for (let index = 0; index < count; index += 1) {
    for (let clicks = 0; clicks < 2; clicks += 1) {
      await click(document.querySelectorAll("#link-table th div[style*=pointer]")[index]);
      orders.add(readShown());
      expect(readKept()).toEqual(kept);
    }
  }
  // As many as today. Lower it only with a reason.
  expect(count).toBeGreaterThanOrEqual(7);
  expect(orders.size).toBeGreaterThan(count);
});

describe("a field with nothing to choose", () => {
  const hosts = ["host-1", "host-2"];
  test("has no button, and without a button there is no bar", async () => {
    await openPage([]);
    expect(getBar()).toBeNull();
    await setLinks([makeLink(0)]);
    expect(getBar()).toBeNull();
    await setLinks([makeLink(0), makeLink(1)]);
    expect(getBar()).toBeNull();
    await setLinks(hosts.map((host, index) => makeLink(index, { host })));
    expect(getFields()).toEqual(["Host"]);
  });

  test("keeps its button while something is chosen or its list is open", async () => {
    await openPage(hosts.map((host, index) => makeLink(index, { host })));
    await tick("Host", "host-1");
    await setLinks([makeLink(0, { host: "host-1" })]);
    expect(isOpen("Host")).toBe(true);
    await tick("Host", "host-1");
    expect(isOpen("Host")).toBe(true);
    await click(getButton("Host"));
    expect(getBar()).toBeNull();
  });

  test("keeps its button while its only value is chosen", async () => {
    await openPage(hosts.map((host, index) => makeLink(index, { host })));
    await tick("Host", hosts[0]);
    await click(getButton("Host"));
    await setLinks([makeLink(0, { host: hosts[0] })]);
    expect(getFields()).toEqual(["Host"]);
    await clearAll();
    expect(getBar()).toBe(null);
  });

  test("lets go of a chosen value whose last command is gone", async () => {
    await openPage([...hosts, "host-3"].map((host, index) => makeLink(index, { host })));
    await tick("Host", "host-3");
    await click(getButton("Host"));
    await setLinks([makeLink(0, { host: "host-1" })]);
    expect(readTable(["Host"])).toEqual([]);
    expect(readCount()).toBe("0 of 1 commands");
    expect(readList(await open("Host")).map(({ value, count, isTicked }) => [value, count, isTicked])).toEqual([["host-1", 1, false], ["host-3", 0, true]]);
    moves.mockClear();
    await tick("Host", "host-3");
    expect(readTable(["Host"])).toEqual([{ Host: "host-1" }]);
    // The row with the keyboard is gone. The keyboard stays in the list, and the page where it is.
    expect(moves.mock.calls).toEqual([]);
    expect(document.getElementById(getButton("Host").getAttribute("aria-controls")).contains(document.activeElement)).toBe(true);
  });
});

describe("while commands arrive", () => {
  const many = (count) => Array.from({ length: count }, (_, index) => makeLink(index, { host: `host-${index}`, ability: { name: `ability ${index % 2}` } }));

  test("an open list gets new values, and keeps the search, the choices and the keyboard", async () => {
    await openPage(many(MAX_WITHOUT_SEARCH + 1));
    await tick("Host", "host-2");
    let list = await open("Host");
    const field = list.querySelector("[type=search]");
    field.focus();
    const text = " HOST-1 ";
    await search(list, text);
    const now = () => readList(list).map(({ value, isTicked }) => [value, isTicked]);
    // A chosen value stays in sight
    expect(now()).toEqual([["host-1", false], ["host-2", true], ["host-10", false]]);
    await setLinks([...many(MAX_WITHOUT_SEARCH + 1), makeLink(99, { host: "host-1new", ability: { name: "ability 9" } })]);
    list = await open("Host");
    expect(now()).toEqual([["host-1", false], ["host-1new", false], ["host-2", true], ["host-10", false]]);
    expect(list.querySelector("[type=search]")).toBe(field);
    expect([field.value, document.activeElement]).toEqual([text, field]);
    expect(readCount()).toBe(`1 of ${MAX_WITHOUT_SEARCH + 2} commands`);
    // Fewer again: the search box stays as long as it holds something
    await setLinks(many(3));
    expect(list.querySelector("[type=search]")?.value).toBe(text);
    // Another list begins without it
    expect(readList(await open("Ability"))).toHaveLength(2);
    expect(isOpen("Host")).toBe(false);
    expect((await open("Host")).querySelector("[type=search]")).toBeNull();
  });

  // Type: the keyboard moves on to another value because of what arrives
  test("the keyboard stays on its value when another one comes above it", async () => {
    const all = makeLinks(12);
    await openPage(all);
    const names = getFields();
    const table = readTable(names);
    for (const name of names) {
      await setLinks(all);
      const values = readList(await open(name)).map(({ value }) => value);
      await setLinks(all.filter((_, index) => table[index][name] !== values[0]));
      const { box } = readList(await open(name)).find(({ value }) => value === values.at(-1));
      box.focus();
      await setLinks(all);
      const items = readList(await open(name));
      expect(items.map(({ value }) => value)).toEqual(values);
      expect([name, items.find((item) => item.box === document.activeElement)?.value]).toEqual([name, values.at(-1)]);
      // Space ticks what has the keyboard
      await click(document.activeElement);
      expect(readList(await open(name)).filter(({ isTicked }) => isTicked).map(({ value }) => value)).toEqual([values.at(-1)]);
      await clearAll();
    }
  });

  test("a result that arrives moves its command to the other status", async () => {
    await openPage([makeLink(0), makeLink(1, { status: -3 }), makeLink(2, { status: -3 })]);
    await tick("Status", "success");
    expect(readCount()).toBe("1 of 3 commands");
    await setLinks([makeLink(0), makeLink(1), makeLink(2, { status: 127 })]);
    expect(isOpen("Status")).toBe(true);
    expect(readList(await open("Status")).map(({ value, count, isTicked }) => [value, count, isTicked])).toEqual([["failed", 1, false], ["success", 2, true]]);
    expect(readCount()).toBe("2 of 3 commands");
  });

  test("only a long list has a search box", async () => {
    await openPage(many(MAX_WITHOUT_SEARCH));
    expect((await open("Host")).querySelector("[type=search]")).toBeNull();
    await setLinks(many(MAX_WITHOUT_SEARCH + 1));
    expect((await open("Host")).querySelector("[type=search]")).not.toBeNull();
  });

  test("a search that finds nothing says so", async () => {
    await openPage(many(MAX_WITHOUT_SEARCH + 1));
    const list = await open("Host");
    expect(list.textContent).not.toContain("No results");
    await search(list, "host-x");
    expect(readList(list)).toEqual([]);
    expect(list.textContent).toContain("No results");
  });
});

test.each([
  ["chosen by the user", async () => {
    const list = find(".operations-header select");
    list.value = "op-2";
    list.dispatchEvent(new Event("change"));
  }],
  ["opened by the page", async () => { store.selectedOperationID = "op-2"; }],
])("another operation, %s, begins without a choice and in its own order", async (_, choose) => {
  await openPage(makeLinks(4));
  await setLinks(makeLinks(6), "op-2");
  await click([...document.querySelectorAll("#link-table th div")].find((head) => textOf(head) === "Ability Name"));
  await tick("Agent", "paw-1");
  expect(readCount()).toBe("1 of 4 commands");
  await choose();
  await flushPromises();
  expect(readCount()).toBe("6 of 6 commands");
  expect(readTable(["Ability"]).map(({ Ability }) => Ability)).toEqual(makeLinks(6).map(({ ability }) => ability.name));
});

describe("the keyboard and a screen reader", () => {
  const press = async (key, more) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
    document.activeElement.dispatchEvent(event);
    await flushPromises();
    return event;
  };
  beforeEach(() => openPage(makeLinks(12)));

  test.each([["Escape", {}, 1], ["Tab", {}, -1], ["Tab", { shiftKey: true }, 0]])("%s %j closes the list, and its button has the keyboard", async (key, more, index) => {
    const boxes = [...(await open("Agent")).querySelectorAll("input")];
    expect(document.activeElement).toBe(boxes[0]);
    boxes.at(index).focus();
    expect((await press(key, more)).defaultPrevented).toBe(key === "Tab");
    expect(isOpen("Agent")).toBe(false);
    expect(document.activeElement).toBe(getButton("Agent"));
  });

  // The places are those that can have the keyboard while the list is open: the button, all in the list, and the page itself
  test("Escape closes the list wherever the keyboard is, and its button has it then", async () => {
    const links = makeLinks(MAX_WITHOUT_SEARCH + 1);
    await setLinks(links.map((link, index) => ({ ...link, host: `host-${index}` })));
    const getPlaces = (list) => [document.body, getButton("Host"), list, ...list.querySelectorAll("input")];
    const { length } = getPlaces(await open("Host"));
    // The search box and a tick for each value are among them
    expect(length).toBe(links.length + 4);
    for (let index = 0; index < length; index += 1) {
      const place = getPlaces(await open("Host"))[index];
      if (place === document.body) document.activeElement.blur();
      else place.focus();
      expect(document.activeElement).toBe(place);
      // Any other key leaves it open
      await press("a");
      expect(isOpen("Host")).toBe(true);
      await press("Escape");
      expect([index, isOpen("Host"), document.activeElement === getButton("Host")]).toEqual([index, false, true]);
    }
    // A closed list has nothing to do with it
    document.activeElement.blur();
    await press("Escape");
    expect(document.activeElement).toBe(document.body);
  });

  test("Tab goes through the list", async () => {
    const boxes = [...(await open("Agent")).querySelectorAll("input")];
    boxes.at(-2).focus();
    expect((await press("Tab")).defaultPrevented).toBe(false);
    expect(isOpen("Agent")).toBe(true);
  });

  // As a mouse does it: the browser takes the keyboard away from what is left, and then sends the click
  const pressOn = (element) => element.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  const clickBeside = async (element) => {
    pressOn(element);
    document.activeElement.blur();
    element.click();
    await flushPromises();
  };

  test("a click beside the list closes it, and its button has the keyboard", async () => {
    const list = await open("Agent");
    await click(list);
    expect(isOpen("Agent")).toBe(true);
    // A finger that only moves the list sends no click
    pressOn(list);
    await clickBeside(find("#link-table"));
    expect(isOpen("Agent")).toBe(false);
    expect(document.activeElement).toBe(getButton("Agent"));
  });

  // Type: the page moves away from the place that a person clicked. The test finds the places itself: every part of the page
  // that holds no other part and does not take the keyboard. The lists take turns. A part of the page can keep a click to
  // itself, as the graph does with a click on a host. Here all of them do, after their own handlers.
  test("a click anywhere beside an open list closes it and leaves the page where it is", async () => {
    await setLinks(makeLinks(3));
    const LEFT_OUT = ["a, button, input, select, textarea, label, [tabindex]", ".modal:not(.is-active)", ".filter-bar"].join();
    const getPlaces = () => [...document.body.querySelectorAll("*")].filter((place) => !place.childElementCount && !place.closest(LEFT_OUT));
    const names = getFields();
    const count = getPlaces().length;
    const keep = (event) => getBar().contains(event.target) || event.stopPropagation();
    for (const name of ["pointerdown", "click"]) {
      document.body.addEventListener(name, keep);
      onTestFinished(() => document.body.removeEventListener(name, keep));
    }
    for (let index = 0; index < count; index += 1) {
      const name = names[index % names.length];
      // A finger that only moves the list sends no click
      pressOn(await open(name));
      const place = getPlaces()[index];
      const what = `${name}: ${place.localName} ${index} ${textOf(place)}`;
      moves.mockClear();
      await clickBeside(place);
      expect([what, moves.mock.calls, isOpen(name), document.activeElement === getButton(name)]).toEqual([what, [], false, true]);
    }
    // As many as today. Lower it only with a reason.
    expect(count).toBeGreaterThanOrEqual(69);
  }, LONG);

  test("a closed list has nothing to do with later clicks", async () => {
    await open("Agent");
    await press("Escape");
    await clickBeside(find("#link-table td"));
    expect(document.activeElement).toBe(document.body);
  });

  test("text that is marked beyond the edge of the list leaves it open", async () => {
    const links = makeLinks(MAX_WITHOUT_SEARCH + 1);
    await setLinks(links.map((link, index) => ({ ...link, host: `host-${index}` })));
    const list = await open("Host");
    await search(list, "host-1");
    // The button of the mouse goes down in the search box and up beside the list. The browser sends the click to what holds both.
    pressOn(list.querySelector("[type=search]"));
    find("#link-table").parentElement.click();
    await flushPromises();
    expect(isOpen("Host")).toBe(true);
    expect(list.querySelector("[type=search]").value).toBe("host-1");
    // A screen reader can click without a mouse
    await click(find("#link-table"));
    expect(isOpen("Host")).toBe(false);
  });

  // Tab can take it out of the page first, to the address field of the browser
  test.each([["at once", () => {}], ["from outside the page", () => document.activeElement.blur()]])("the keyboard that goes to another place %s closes the list", async (_, leave) => {
    await open("Agent");
    getButton("Agent").focus();
    expect(isOpen("Agent")).toBe(true);
    leave();
    getButton("Tactic").focus();
    await flushPromises();
    expect(isOpen("Agent")).toBe(false);
    expect(document.activeElement).toBe(getButton("Tactic"));
  });

  // In a window that is not in front, a browser moves the keyboard and sends no event about it
  test.each([[""], [" without a word"]])("a click on something else that takes the keyboard%s leaves it there", async (isSilent) => {
    const hold = (event) => isSilent && event.stopImmediatePropagation();
    window.addEventListener("focusin", hold, true);
    onTestFinished(() => window.removeEventListener("focusin", hold, true));
    await open("Agent");
    const other = find(".operations-header select");
    // A window that opens takes it only after the list has lost it
    document.activeElement.blur();
    await flushPromises();
    // Nor does the list close when a person goes to another window of the computer
    expect(isOpen("Agent")).toBe(true);
    other.focus();
    await click(other);
    expect(isOpen("Agent")).toBe(false);
    expect(document.activeElement).toBe(other);
  });

  test("only one list is open, and each has its own id", async () => {
    const ids = new Set();
    for (const name of getFields()) {
      ids.add((await open(name)).id);
      expect(getFields().filter(isOpen)).toEqual([name]);
    }
    expect(ids.size).toBe(getFields().length);
  });

  test("everything in the bar has a name", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // One list is so long that it has a search box
    const links = makeLinks(MAX_WITHOUT_SEARCH + 1);
    await setLinks(links.map((link, index) => ({ ...link, host: `host-${index}` })));
    const searches = [];
    for (const name of getFields()) {
      const list = await open(name);
      if (list.querySelector("[type=search]")) searches.push(name);
      const [first] = readList(list);
      await click(first.box);
      const { violations } = await axe.run({ include: [getBar()] }, { rules: { region: { enabled: false }, "color-contrast": { enabled: false } } });
      expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
    }
    expect(searches).toEqual(["Host"]);
  }, LONG);
});

// The test browser places nothing, so this reads the styles
test("in a small window an open list lies within the bar, and shows the whole of a long value", async () => {
  await openPage(makeLinks(2).map((link, index) => ({ ...link, host: `${"long-name".repeat(30)}-${index}` })));
  const list = await open("Host");
  const small = rules.filter(({ media }) => !/min-width|print/.test(media));
  const read = (element, name) => orderRules(small, name).findLast(({ selector }) => element.matches(selector))?.read(name);
  // What an absolute list is placed in
  let place = list.parentElement;
  while (place && !/relative|absolute|fixed|sticky/.test(read(place, "position") ?? "")) place = place.parentElement;
  expect(place).toBe(getBar());
  expect(read(list, "position")).toBe("absolute");
  expect(read(list, "max-width")).toMatch(/^min\(.*100%\)$/);
  const value = list.querySelector(".value");
  expect(read(value, "overflow-wrap")).toBe("anywhere");
  expect(read(value, "text-overflow")).toBeUndefined();
  expect(value.textContent).toMatch(/^(long-name){30}-0$/);
});
