import { flushPromises, mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { vi } from "vitest";

import OperationsView from "@/views/OperationsView.vue";
import { makeLink, makeServer } from "./changesServer";
import { prepare } from "./explore";

// "View Command" and "View Output" of each step open a menu beside the table. It is there for the mouse and for the keyboard, and
// whatever happens on the page, nobody loses what is written in it. The tests find the menus themselves.
vi.mock("bulma-toast", () => ({ toast: vi.fn() }));
prepare();

const SECOND = 1000;
const pass = async (time) => {
  await vi.advanceTimersByTimeAsync(time);
  await flushPromises();
};
let server;
let page;
let place;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "Date"], now: new Date("2026-12-22T12:00:00Z") });
  server = makeServer();
  // Two steps wait for a yes
  const waiting = { status: -1, finish: null, output: "False" };
  ["wait-1", "wait-2"].forEach((id) => find().chain.push({ ...makeLink(id, "a1"), ...waiting }));
  place = document.body.appendChild(document.createElement("div"));
  page = mount(OperationsView, {
    attachTo: place,
    global: {
      plugins: [createPinia()], provide: { $api: server.$api }, directives: { tooltip: () => {} },
      stubs: { "font-awesome-icon": true, "router-link": true, "v-network-graph": true }, config: { warnHandler: () => {} },
    },
  });
  await pass(SECOND);
  await page.find(".operations-header select").setValue("op-1");
  await pass(SECOND);
});
afterEach(() => {
  page.unmount();
  place.remove();
});
const find = () => server.find("operations", "op-1");
const menus = () => [...document.querySelectorAll("#link-table .link-menu")];
const withField = () => menus().filter((menu) => menu.querySelector("textarea"));
const isOpen = (menu) => menu.querySelector(".v-popper").classList.contains("v-popper--shown");
const openOnes = () => menus().filter(isOpen);
async function point(element, type) {
  element.dispatchEvent(new MouseEvent(type));
  await pass(SECOND);
}
async function press(key) {
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  await pass(SECOND);
}
async function focus(element) {
  element.focus();
  await pass(SECOND);
}
// Each menu once under the mouse, so that everything in them is there
async function openAll() {
  for (const menu of menus()) {
    await point(menu, "mouseenter");
    await point(menu, "mouseleave");
  }
}
async function type(menu, text) {
  await point(menu, "mouseenter");
  const field = menu.querySelector("textarea");
  await focus(field);
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  await pass(0);
  return field;
}

test("one menu is open at a time, for the mouse and for the keyboard, and all are there", async () => {
  // Two for each of the four steps with an output, one for the two others
  expect(menus().length).toBeGreaterThanOrEqual(10);
  for (const menu of menus()) {
    await point(menu, "mouseenter");
    expect(openOnes()).toEqual([menu]);
    await point(menu, "mouseleave");
    expect(openOnes()).toEqual([]);
    await focus(menu.querySelector("button"));
    expect(openOnes()).toEqual([menu]);
  }
  await focus(page.find(".operations-header select").element);
  expect(openOnes()).toEqual([]);
});

test("a menu lies above the frame of the table and never makes it scroll", async () => {
  await openAll();
  const poppers = menus().map((menu) => menu.querySelector(".v-popper__popper"));
  expect(poppers.map((popper) => popper.style.position)).toEqual(poppers.map(() => "fixed"));
});

test("a menu stays open while somebody types in it, whatever the mouse does, and Escape closes it", async () => {
  await openAll();
  const fields = withField();
  expect(fields.length).toBeGreaterThanOrEqual(2);
  for (const menu of fields) {
    const field = await type(menu, "echo typed");
    // Away, and over all other rows
    await point(menu, "mouseleave");
    for (const other of menus().filter((one) => one !== menu)) await point(other, "mouseenter");
    expect(openOnes()).toEqual([menu]);
    expect([document.activeElement, field.value]).toEqual([field, "echo typed"]);
    await press("Escape");
    expect(openOnes()).toEqual([]);
    expect(document.activeElement).toBe(menu.querySelector("button"));
    // What was typed is still there
    await point(menu, "mouseenter");
    expect(openOnes()).toEqual([menu]);
    expect(field.value).toBe("echo typed");
    await point(menu, "mouseleave");
    document.activeElement.blur();
  }
});

// What an agent, somebody else or the server can do meanwhile
const news = {
  "a new step": () => server.addLink(find(), makeLink("new", "a2")),
  "a result of another step": () => server.change(find().chain[1], { status: 1 }),
  "an agent that leaves": () => server.setGroup(find(), find().host_group.slice(1)),
  "a new state": () => server.change(find(), { autonomous: 1 }),
};
test.each(Object.keys(news))("a menu stays open while somebody types in it after %s", async (what) => {
  const [menu] = (await openAll(), withField());
  const field = await type(menu, "echo typed");
  news[what]();
  await pass(10 * SECOND);
  expect(field.isConnected && isOpen(menu)).toBe(true);
  expect([document.activeElement, field.value]).toEqual([field, "echo typed"]);
});

test("the window of the output closes the menu, which stays closed until the mouse or the keyboard comes again", async () => {
  const buttons = menus().map((menu) => menu.querySelector("button")).filter((button) => button.textContent.trim() === "View Output");
  expect(buttons.length).toBeGreaterThanOrEqual(4);
  for (const button of buttons) {
    const menu = button.closest(".link-menu");
    await point(menu, "mouseenter");
    button.focus();
    button.click();
    await pass(SECOND);
    expect(document.querySelectorAll(".modal.is-active").length).toBe(1);
    expect(openOnes()).toEqual([]);
    await point(menu, "mouseleave");
    await press("Escape");
    expect(document.querySelectorAll(".modal.is-active").length).toBe(0);
    expect(document.activeElement).toBe(button);
    expect(openOnes()).toEqual([]);
    await focus(page.find(".operations-header select").element);
    await focus(button);
    expect(openOnes()).toEqual([menu]);
  }
});

test("the menu does not lie on the window of the output, also in a browser that gives a pressed button no focus", async () => {
  const [menu] = menus().filter((one) => one.querySelector("button").textContent.trim() === "View Output");
  await point(menu, "mouseenter");
  expect(openOnes()).toEqual([menu]);
  menu.querySelector("button").click();
  await pass(SECOND);
  expect(document.querySelectorAll(".modal.is-active").length).toBe(1);
  expect(openOnes()).toEqual([]);
});

test("a button that was pressed with the mouse opens nothing when somebody comes back to the page", async () => {
  const [menu] = menus();
  const button = menu.querySelector("button");
  // The browser shows no focus on it then
  const matches = vi.spyOn(button, "matches").mockImplementation((selector) => selector !== ":focus-visible" && Element.prototype.matches.call(button, selector));
  button.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  await pass(SECOND);
  expect(openOnes()).toEqual([]);
  matches.mockRestore();
});
