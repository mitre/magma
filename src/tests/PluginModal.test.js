import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import axios from "axios";
import { axe, toHaveNoViolations } from "jest-axe";
import { routeLocationKey, routerKey } from "vue-router";
import { vi } from "vitest";
import Navigation from "../components/core/Navigation.vue";
import { useCoreDisplayStore } from "../stores/coreDisplayStore";
import { PLUGIN_STATES } from "../utils/pluginUtil";

expect.extend(toHaveNoViolations);
beforeEach(() => ["error", "log"].forEach((name) => vi.spyOn(console, name).mockImplementation(() => {})));
afterEach(() => vi.restoreAllMocks());

const all = ["on", "off", "reload"];
const makePlugin = (name, state, live = all, other = {}) => ({
  name,
  description: `About ${name}`,
  address: `/plugin/${name}/gui`,
  enabled: state === "on",
  state,
  live,
  enabled_next_start: state === "on",
  ...other,
});
const makePlugins = () => [
  makePlugin("access", "on"),
  makePlugin("atomic", "on", []),
  // It failed when Caldera started, and was then turned off for the next start
  makePlugin("builder", "needs_restart", [], { enabled_next_start: false }),
  makePlugin("compass", "off"),
  makePlugin("fieldmanual", "off", []),
  makePlugin("human", "failed"),
  makePlugin("magma", "on", []),
];
const refuse = (status, data) => {
  throw Object.assign(new Error("refused"), { response: { status, data } });
};
const lost = () => {
  throw new Error("Network Error");
};
const inUse = { error: "The plugin is in use", details: { reasons: ['operation "Test"', 'agent "abc"'] } };

// Shows the menu with a stand-in for Caldera. change() gets the plugin and the change, and returns what is new in the answer.
async function openMenu({ group = "RED", collapsed = false, plugins = makePlugins(), change = () => ({}), page = "", isAttached = false } = {}) {
  const answer = (action) => async (url, body) => {
    const name = decodeURIComponent(url.match(/^\/api\/v2\/plugins\/([^/]+)/)[1]);
    const plugin = plugins.find((item) => item.name === name);
    const enabled = action === "reload" ? true : body.enabled;
    const done = { enabled, state: enabled ? "on" : "off", enabled_next_start: enabled };
    const { saved = true, reasons = [], ...news } = { ...done, ...(await change(plugin, { action, ...body })) };
    Object.assign(plugin, news);
    return { data: { ...plugin, saved, reasons } };
  };
  const lists = {
    "/api/v2/plugins": () => plugins.map((plugin) => ({ ...plugin })),
    "/api/v2/health": () => ({ access: group, version: "5" }),
    // The settings say something else, to show that the page does not believe them
    "/api/v2/config/main": () => ({ plugins: plugins.filter(({ enabled }) => !enabled).map(({ name }) => name) }),
  };
  const $api = {
    get: vi.fn(async (url) => ({ data: lists[url]() })),
    patch: vi.fn(answer("switch")),
    post: vi.fn(answer("reload")),
  };
  const router = { push: vi.fn() };
  const coreStore = { userSettings: { collapseNavigation: collapsed } };
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false, initialState: { coreStore } });
  const wrapper = mount({ template: "<main><Suspense><Navigation /></Suspense></main>" }, {
    attachTo: isAttached ? document.body : undefined,
    global: {
      components: { Navigation },
      plugins: [pinia],
      provide: { $api, [routerKey]: router, [routeLocationKey]: { params: { pluginName: page } } },
      stubs: { "font-awesome-icon": true, "router-link": { props: ["to"], template: '<a :href="to"><slot /></a>' } },
    },
  });
  await flushPromises();

  const plugin = wrapper.find(".modal");
  const buttons = () => plugin.findAll("button");
  const button = (label) => buttons().find((item) => [item.text(), item.attributes("aria-label")].includes(label));
  const click = async (label) => {
    await button(label).trigger("click");
    await flushPromises();
  };
  const openWindow = async () => {
    await wrapper.findAll("button").find((item) => `${item.text()}${item.attributes("aria-label")}`.includes("Manage plugins")).trigger("click");
    await flushPromises();
  };
  return { $api, router, wrapper, window: plugin, button, buttons, click, openWindow, message: () => plugin.find("[role=alert]") };
}

const menus = [["open", false], ["collapsed", true]];
const row = (window, name) => window.findAll("tbody tr").find((item) => item.text().startsWith(name)).text();

describe.each(menus)("from the %s menu", (_, collapsed) => {
  test.each([
    ["Turn on", "compass", 'Turn on "compass"? Caldera keeps running.', {}, "is-success", '"compass" is on.'],
    ["Turn off", "access", 'Turn off "access"? Its pages and abilities disappear for everyone on this server. Agents stay connected and nobody is logged out.', {}, "is-success", '"access" is off.'],
    ["Reload", "access", 'Reload "access" from disk? It is off for a moment. Changes to its web page still need a new build', {}, "is-success", '"access" was loaded again from disk.'],
    ["Turn off at next start", "atomic", `"atomic" can't be changed while Caldera runs. Your choice is saved and applies at the next start.`, { enabled: true, state: "needs_restart", reasons: ["no live support"] }, "is-info", '"atomic" is on now. It will be off after the next start of Caldera.', "no live support"],
    ["Turn on at next start", "builder", `"builder" can't be changed while Caldera runs.`, { enabled: false, state: "needs_restart" }, "is-info", '"builder" is off now. It will be on after the next start of Caldera.'],
    ["Turn off", "human", 'Turn off "human"? It could not be started.', {}, "is-success", '"human" is off.'],
    ["Turn off", "access", "", { state: "needs_restart", live: [], reasons: ["a program still runs"] }, "is-warning", '"access" is off, but part of it is still running. Restart Caldera to finish.', "a program still runs"],
    ["Reload", "access", "", { enabled: false, state: "needs_restart", live: [], reasons: ["a program still runs"] }, "is-warning", '"access" is off, but part of it is still running. Restart Caldera to finish.', "a program still runs"],
    // Started by hand, and not in the settings
    ["Reload", "access", "", { enabled_next_start: false, state: "needs_restart", reasons: ["not in the settings"] }, "is-warning", '"access" was loaded again from disk. Caldera also says:', "not in the settings"],
    ["Reload", "access", "", { enabled_next_start: false, state: "needs_restart", reasons: [] }, "is-success", '"access" was loaded again from disk.'],
    ["Reload", "access", "", { enabled_next_start: false, state: "needs_restart", reasons: ["not in the settings", "data/x.yml could not be loaded completely"] }, "is-warning", '"access" was loaded again from disk. Caldera also says:', "data/x.yml could not be loaded completely"],
    // Some of its files are broken, or an id is taken
    ["Turn on", "compass", "", { saved: false, reasons: ["data/x.yml could not be loaded completely"] }, "is-warning", "After a crash the old choice comes back. Not everything in it could be loaded:", "data/x.yml could not be loaded completely"],
    ["Turn on", "compass", "", { reasons: ["data/x.yml could not be loaded completely"] }, "is-warning", '"compass" is on. Not everything in it could be loaded:', "data/x.yml could not be loaded completely"],
    ["Reload", "access", "", { reasons: ["data/x.yml could not be loaded completely"] }, "is-warning", '"access" was loaded again from disk. Not everything in it could be loaded:', "data/x.yml could not be loaded completely"],
    ["Turn on", "compass", "", { reasons: [], not_loaded: ['ability "ab-1"'] }, "is-warning", '"compass" is on. Not everything in it could be loaded:', 'ability "ab-1" was left out, because something that you cannot see has its id'],
    ["Turn on", "compass", "", { saved: false }, "is-warning", "The change works now, but could not be written to the settings file. After a crash the old choice comes back."],
    ["Turn on at next start", "builder", "", { enabled: false, state: "needs_restart", saved: false }, "is-warning", "the choice could not be written to the settings file, so a restart may bring back the old one."],
    ["Turn off", "access", "", { state: "needs_restart", live: [], saved: false, reasons: ["a program still runs"] }, "is-warning", "Restart Caldera to finish. But the choice could not be written to the settings file, so a restart may bring back the old one.", "a program still runs"],
  ])("%s: %s is asked first, and the answer is shown", async (label, name, question, news, type, text, reason = "") => {
    const { $api, window, click, openWindow, message } = await openMenu({ collapsed, change: () => news });
    await openWindow();

    await click(`${label}: ${name}`);
    expect(window.text()).toContain(question);
    expect($api.patch).not.toHaveBeenCalled();
    expect($api.post).not.toHaveBeenCalled();

    await click(label);
    const timeout = { timeout: 90000 };
    if (label === "Reload") expect($api.post.mock.calls).toEqual([[`/api/v2/plugins/${name}/reload`, {}, timeout]]);
    else expect($api.patch.mock.calls).toEqual([[`/api/v2/plugins/${name}`, { enabled: label.includes("on") }, timeout]]);
    expect(message().classes()).toContain(type);
    expect(message().text()).toContain(text);
    expect(message().text()).toContain(reason);
  });

  test.each([
    ["Turn off", "access", 409, inUse, '"access" was not changed. The plugin is in use.', 'operation "Test"'],
    ["Turn off", "access", 409, { error: "Another plugin change is running", details: { plugin: "compass" } }, "Another plugin change is running. Try again in a moment.", ""],
    ["Turn off", "access", 409, { error: "Another plugin change is running" }, "Another plugin change is running. Try again in a moment.", ""],
    ["Turn on", "compass", 500, { error: "Failed", details: { state: "failed", reasons: ["ValueError: x"] } }, '"compass" could not be started, and the change was undone. It is off now.', "ValueError: x"],
    ["Reload", "access", 500, { error: "Failed", details: { state: "on", reasons: ["ValueError: x"] } }, "The old code runs again.", "ValueError: x"],
    ["Reload", "access", 500, { error: "Failed", details: { state: "needs_restart", reasons: ["ValueError: x"] } }, '"access" could not be reloaded, and not everything could be undone. Restart Caldera to finish.', "ValueError: x"],
    ["Turn on", "compass", 403, { error: "Only a red user may change plugins" }, '"compass" was not changed. Only a red user may change plugins.', ""],
    ["Turn on", "compass", 401, "401: Unauthorized", "Nothing was changed, because you are no longer logged in.", ""],
  ])("%s: %s refused with %i says why", async (label, name, status, data, text, reason) => {
    const { click, openWindow, message } = await openMenu({ collapsed, change: () => refuse(status, data) });
    await openWindow();
    await click(`${label}: ${name}`);
    await click(label);
    expect(message().text()).toContain(text);
    expect(message().text()).toContain(reason);
  });
});

describe.each(menus)("in the %s menu", (_, collapsed) => {
  test("a click on a plugin that is off asks to turn it on, and the menu follows without a new page", async () => {
    const { wrapper, window, click } = await openMenu({ collapsed });
    expect(wrapper.find('[href="/plugins/compass"]').exists()).toBe(false);
    await wrapper.findAll("p").find((item) => item.text() === "compass").trigger("click");
    await flushPromises();
    expect(window.classes()).toContain("is-active");
    expect(window.text()).toContain('Turn on "compass"?');
    await click("Turn on");
    expect(wrapper.find('[href="/plugins/compass"]').exists()).toBe(true);
  });

  test("the plugins come from the running server, not from the settings, and magma has no entry", async () => {
    const { wrapper } = await openMenu({ collapsed });
    const links = wrapper.findAll("a").map((link) => link.attributes("href")).filter((to) => /^\/(plugins|docs)\//.test(to));
    expect(links).toEqual(["/plugins/access", "/plugins/atomic"]);
  });

  // Finds the controls on the page itself: everything that opens the window for a red user
  test.each(["BLUE", "", "other"])("group '%s' sees nothing that manages plugins", async (group) => {
    const states = ["on", "off", "failed", "needs_restart"];
    const plugins = states.flatMap((state) => [[], all].map((live) => makePlugin(`${state} ${live.length}`, state, live)));
    const find = (wrapper) => wrapper.findAll("button, a, input, [role=button], .is-clickable").filter((item) => !item.element.closest(".modal"));
    const name = (item) => `${item.element.tagName} ${item.text() || item.attributes("aria-label") || item.attributes("id")}`;

    const red = await openMenu({ collapsed, plugins });
    const { modals } = useCoreDisplayStore();
    const [openers, others] = [[], []];
    for (const link of red.wrapper.findAll("a")) link.element.removeAttribute("href");
    for (const item of find(red.wrapper)) {
      if (item.text() === "Log out" || item.element.closest("#expandCollapse")) continue;
      modals.core.showPluginPopup = false;
      await item.trigger("click");
      (modals.core.showPluginPopup ? openers : others).push(name(item));
    }
    expect(openers.filter((item) => item.startsWith("BUTTON"))).toEqual(["BUTTON Manage plugins"]);
    expect(openers.length).toBe(1 + plugins.filter(({ enabled }) => !enabled).length);

    const { wrapper, window } = await openMenu({ group, collapsed, plugins });
    expect(window.exists()).toBe(false);
    const seen = find(wrapper).map(name);
    expect(seen).toEqual(expect.arrayContaining(others));
    expect(seen.filter((item) => openers.includes(item))).toEqual([]);
  });

  // Finds everything on the page itself, so a new button is tried too
  test.each(["BLUE", "RED", ""])("no single click changes a plugin for group '%s'", async (group) => {
    const { $api, wrapper } = await openMenu({ group, collapsed });
    const elements = wrapper.findAll("*");
    expect(elements.length).toBeGreaterThan(50);
    // The test browser cannot go to another page
    for (const link of wrapper.findAll("a")) link.element.removeAttribute("href");
    const { modals } = useCoreDisplayStore();
    const opened = new Set();
    for (const element of elements) {
      await element.trigger("click");
      await flushPromises();
      if (!modals.core.showPluginPopup) continue;
      opened.add(element.text());
      modals.core.showPluginPopup = false;
    }
    expect($api.patch).not.toHaveBeenCalled();
    expect($api.post.mock.calls.filter(([url]) => url !== "/logout")).toEqual([]);
    // The gear itself has no text
    const openers = ["builder", "compass", "fieldmanual", "human", ...(collapsed ? ["Manage plugins"] : [])];
    expect([...opened].filter(Boolean).sort()).toEqual(group === "RED" ? openers.sort() : []);
  });
});

test("the window waits for the answer: it stays open, is locked, and claims nothing", async () => {
  let finish;
  const { window, buttons, click, openWindow, message } = await openMenu({ change: () => new Promise((resolve) => (finish = resolve)) });
  await openWindow();
  await click("Turn on: compass");
  await click("Turn on");

  await window.find(".modal-background").trigger("click");
  expect(window.classes()).toContain("is-active");
  expect(buttons().every((item) => item.element.disabled)).toBe(true);
  expect(message().exists()).toBe(false);
  expect(window.text()).toContain("Waiting for Caldera. This can take a minute. Agents and other pages may have to wait too.");

  finish({});
  await flushPromises();
  expect(message().text()).toBe('"compass" is on.');
  await click("Close");
  expect(window.classes()).not.toContain("is-active");
});

// Every order in which the lists of three openings can come in. The user confirms or cancels as soon as that is possible.
const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
test.each(orders.flatMap((order) => ["Turn on", "Cancel"].map((label) => [order, label])))("lists that come in the order %o do not disturb the window after '%s'", async (order, label) => {
  let finish;
  const { $api, wrapper, window, button, buttons, click, message } = await openMenu({ change: () => new Promise((resolve) => (finish = resolve)) });
  const lists = [];
  // The real client, so that a list that nobody waits for is dropped as in the browser
  const adapter = (config) =>
    new Promise((resolve) => {
      const data = makePlugins().map((plugin) => ({ ...plugin, description: `list ${lists.length}` }));
      lists.push(() => resolve({ data, status: 200, headers: {}, config }));
    });
  $api.get.mockImplementation(axios.create({ adapter }).get);
  const isLocked = () => buttons().filter((item) => item.text() !== "Close").every((item) => item.element.disabled);
  const settle = async () => {
    // The client needs a few steps more than the page
    for (let i = 0; i < 5; i += 1) await flushPromises();
  };

  for (const opening of [0, 1, 2]) {
    if (opening) await click("Close");
    await wrapper.findAll("p").find((item) => item.text() === "compass").trigger("click");
    await settle();
  }
  expect(lists.length).toBe(3);

  let isListHere = false;
  for (const list of order) {
    lists[list]();
    await settle();
    if (list === 2) {
      expect(window.text()).toContain('Turn on "compass"?');
      await click(label);
      isListHere = true;
    }
    if (!isListHere) {
      expect(isLocked()).toBe(true);
      expect(window.text()).not.toContain('Turn on "compass"?');
    } else if (label === "Turn on") {
      await window.find(".modal-background").trigger("click");
      expect(window.classes()).toContain("is-active");
      expect(isLocked()).toBe(true);
      expect(window.text()).toContain("Waiting for Caldera.");
    } else {
      expect(isLocked()).toBe(false);
      expect(window.text()).toContain("list 2");
      expect(window.text()).not.toContain('Turn on "compass"?');
    }
  }
  if (label === "Cancel") return expect($api.patch).not.toHaveBeenCalled();

  expect($api.patch).toHaveBeenCalledTimes(1);
  finish({});
  await settle();
  expect(message().text()).toBe('"compass" is on.');
  lists[3]();
  await settle();
  expect(button("Close").element.disabled).toBe(false);
  expect(isLocked()).toBe(false);
});

test("the keyboard stays in the window, whatever it shows, and goes back to the menu", async () => {
  let finish;
  const { wrapper, window, button, click } = await openMenu({ change: () => new Promise((resolve) => (finish = resolve)), isAttached: true });
  const title = window.find("#plugin-window-title").element;
  const press = async (key) => {
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    await flushPromises();
  };
  const gear = wrapper.find("[aria-label='Manage plugins']");
  gear.element.focus();
  await gear.trigger("click");
  await flushPromises();
  expect(document.activeElement).toBe(title);

  for (const [label, next] of [["Turn on: compass", "Cancel"], ["Turn on: compass", "Turn on"]]) {
    button(label).element.focus();
    await click(label);
    expect(document.activeElement).toBe(title);
    button(next).element.focus();
    await click(next);
  }
  // Until the answer is there
  await press("Escape");
  expect(window.classes()).toContain("is-active");
  finish({});
  await flushPromises();
  expect(document.activeElement).toBe(title);

  await press("Escape");
  expect(window.classes()).not.toContain("is-active");
  expect(document.activeElement).toBe(gear.element);
  wrapper.unmount();
});

test("a change can be cancelled", async () => {
  const { $api, window, click, openWindow } = await openMenu();
  await openWindow();
  await click("Turn off: access");
  await click("Cancel");
  expect($api.patch).not.toHaveBeenCalled();
  expect(row(window, "access")).toContain("on");
});

test("without an answer the user can check again", async () => {
  const { $api, click, openWindow, message, button } = await openMenu({
    change: (plugin) => {
      Object.assign(plugin, { enabled: true, state: "on", enabled_next_start: true });
      throw new Error("Network Error");
    },
  });
  await openWindow();
  await click("Turn on: compass");
  const get = $api.get.getMockImplementation();
  $api.get.mockRejectedValue(new Error("Network Error"));
  await click("Turn on");
  expect(message().text()).toContain("Caldera did not answer. The change may still finish.");
  expect(button("Turn on: compass")).toBeTruthy();

  $api.get.mockImplementation(get);
  await click("Check again");
  expect(message().text()).toContain('"compass" is on now.');
  expect(button("Turn off: compass")).toBeTruthy();
});

test("does not say that Caldera answers again while it is still gone, however often the user checks", async () => {
  const { $api, click, openWindow, message } = await openMenu({ change: lost });
  await openWindow();
  await click("Turn on: compass");
  $api.get.mockRejectedValue(new Error("Network Error"));
  await click("Turn on");
  for (const _ of [1, 2, 3]) {
    await click("Check again");
    expect(message().text()).toContain("Caldera did not answer. The change may still finish.");
    expect(message().text()).not.toContain("answers again");
  }
});

// Else the window stays locked without a word when Caldera hangs
test("no request of the window waits for ever", async () => {
  const { $api, click, openWindow } = await openMenu();
  Object.values($api).forEach((call) => call.mockClear());
  await openWindow();
  for (const [label, name] of [["Turn off", "access"], ["Turn on", "compass"], ["Reload", "compass"]]) {
    await click(`${label}: ${name}`);
    await click(label);
  }
  const options = Object.entries($api).flatMap(([method, call]) => call.mock.calls.map((args) => [args[0], args[method === "get" ? 1 : 2]]));
  expect(options.length).toBe(7);
  for (const [url, { timeout }] of options) {
    expect(timeout, url).toBeGreaterThan(0);
    expect(timeout, url).toBeLessThanOrEqual(90000);
  }
});

test.each(menus)("a plugin's name stays one part of the address, whatever is in it, in the %s menu", async (_, collapsed) => {
  const name = "a/../b?c#d %";
  const page = `/plugins/${encodeURIComponent(name)}`;
  const { $api, wrapper, router, click, openWindow } = await openMenu({ collapsed, page: name, plugins: [makePlugin(name, "on")] });
  expect(wrapper.findAll("a").filter((link) => link.text() === name).map((link) => link.attributes("href"))).toEqual([page]);
  const display = useCoreDisplayStore();
  display.addTab(name, page);
  await openWindow();
  for (const label of ["Reload", "Turn off"]) {
    await click(`${label}: ${name}`);
    await click(label);
  }
  const address = `/api/v2/plugins/${encodeURIComponent(name)}`;
  expect([$api.post.mock.calls[0][0], $api.patch.mock.calls[0][0]]).toEqual([`${address}/reload`, address]);
  expect([display.openTabs, router.push.mock.calls]).toEqual([[], [["/"]]]);
});

test("says so when the list cannot be loaded", async () => {
  const { $api, click, openWindow, message } = await openMenu();
  const get = $api.get.getMockImplementation();
  $api.get.mockRejectedValue(new Error("Network Error"));
  await openWindow();
  expect(message().text()).toContain("The list could not be loaded, so it may be out of date.");
  $api.get.mockImplementation(get);
  await click("Check again");
  expect(message().exists()).toBe(false);
});

test.each([
  ["access", {}, ["agents"], [["/"]]],
  ["atomic", {}, ["agents"], []],
  ["access", { enabled: true, state: "needs_restart" }, ["agents", "access"], []],
])("on the page of %s, turning off access with the answer %o", async (page, news, tabs, pushes) => {
  const { router, click, openWindow } = await openMenu({ page, change: () => news });
  const display = useCoreDisplayStore();
  display.addTab("agents", "/agents");
  display.addTab("access", "/plugins/access");
  await openWindow();
  await click("Turn off: access");
  await click("Turn off");
  expect(display.openTabs.map(({ name }) => name)).toEqual(tabs);
  expect(router.push.mock.calls).toEqual(pushes);
});

describe.each([
  ["comes at once", null],
  ["comes after Check again", ({ click }) => click("Check again")],
  ["comes when the window is opened again", async ({ click, openWindow }) => [await click("Close"), await openWindow()]],
])("on the page of a plugin, when the list %s", (_, again) => {
  const off = { enabled: false, state: "off", enabled_next_start: false };
  const leftOff = { enabled: false, state: "needs_restart", live: [] };
  const forAMoment = { enabled: false, state: "off" };
  test.each([
    ["is left after it was turned off", "Turn off", off, () => off, true],
    ["is left after it was turned off without an answer", "Turn off", off, lost, true],
    ["is left after a reload that ended with the plugin off", "Reload", leftOff, () => leftOff, true],
    ["is left after a reload that failed", "Reload", leftOff, () => refuse(500, { error: "Failed", details: { state: "needs_restart" } }), true],
    ["stays during a reload that takes too long", "Reload", forAMoment, lost, false],
    ["stays during a reload by someone else", "Reload", forAMoment, () => refuse(409, { error: "Another plugin change is running", details: { plugin: "access" } }), false],
  ])("it %s", async (_, label, now, answer, isLeft) => {
    const menu = await openMenu({ page: "access", change: (plugin) => (Object.assign(plugin, now), answer()) });
    const { $api, router, window, click, openWindow } = menu;
    const display = useCoreDisplayStore();
    display.addTab("agents", "/agents");
    display.addTab("access", "/plugins/access");
    await openWindow();
    await click(`${label}: access`);
    const get = $api.get.getMockImplementation();
    if (again) $api.get.mockRejectedValue(new Error("Network Error"));
    await click(label);
    if (again) {
      expect(router.push).not.toHaveBeenCalled();
      $api.get.mockImplementation(get);
      await again(menu);
    }
    expect(row(window, "access")).toMatch(/off|needs a restart/);
    expect(router.push.mock.calls).toEqual(isLeft ? [["/"]] : []);
    expect(display.openTabs.map(({ name }) => name)).toEqual(isLeft ? ["agents"] : ["agents", "access"]);
  });
});

test.each([
  ["is left", "nothing else", null],
  ["is left", "a refused reload", () => refuse(409, { error: "The plugin cannot be reloaded", details: { reasons: ["x"] } })],
  ["stays", "a reload without an answer", lost],
  ["stays", "a reload that worked", () => ({})],
])("the page of a plugin %s when it goes off after a turn-off without an answer and %s", async (end, _, reload) => {
  const answers = [lost, reload];
  const plugins = makePlugins();
  const { router, click, openWindow } = await openMenu({ plugins, page: "access", change: () => answers.shift()() });
  await openWindow();
  for (const label of ["Turn off", ...(reload ? ["Reload"] : [])]) {
    await click(`${label}: access`);
    await click(label);
  }
  expect(router.push).not.toHaveBeenCalled();

  Object.assign(plugins[0], { enabled: false, state: "off" });
  await click("Close");
  await openWindow();
  expect(router.push.mock.calls).toEqual(end === "is left" ? [["/"]] : []);
});

// Every kind of answer goes through the same steps
test.each([200, 400, 401, 403, 404, 409, 422, 500, 503])("after an answer with %i the list is loaded again and the buttons work", async (status) => {
  const { $api, buttons, click, openWindow, message } = await openMenu({ change: () => (status === 200 ? {} : refuse(status, "Sorry")) });
  await openWindow();
  for (const [label, name] of [["Turn off", "access"], ["Turn on", "compass"], ["Reload", "compass"]]) {
    if (status !== 200 && label === "Reload") continue;
    await click(`${label}: ${name}`);
    $api.get.mockClear();
    await click(label);
    expect(message().exists()).toBe(true);
    expect($api.get.mock.calls.map(([url]) => url)).toEqual(["/api/v2/plugins"]);
    expect(buttons().some((item) => item.element.disabled)).toBe(false);
  }
});

test("shows each state in words, and offers nothing for magma", async () => {
  const { window, openWindow } = await openMenu({
    plugins: [
      ...makePlugins(),
      makePlugin("emu", "failed", [], { enabled_next_start: true }),
      makePlugin("ssl", "needs_restart", [], { enabled: true }),
    ],
  });
  await openWindow();
  expect(row(window, "emu")).toMatch(/failed to start.*The server log says why.*Off now, on after the next start.*Turn off at next start/);
  expect(row(window, "ssl")).toMatch(/needs a restart.*On now, off after the next start.*Turn on at next start/);
  expect(row(window, "magma")).toMatch(/on.*Always on/);
  expect(row(window, "fieldmanual")).toMatch(/off.*Its start may install software, so it can only be turned on at the server: stop Caldera, add it to "plugins" in the settings file, then start Caldera\./);
});

// Every plugin that the fields of the API can describe, all in one list
test("every plugin has one clear state, and says why when it failed or needs a restart", async () => {
  const yesNo = [true, false];
  const plugins = Object.keys(PLUGIN_STATES).flatMap((state) => yesNo.flatMap((enabled) => yesNo.flatMap((enabled_next_start) =>
    [[], all].map((live) => makePlugin(`${state}-${enabled}-${enabled_next_start}-${live.length}`, state, live, { enabled, enabled_next_start }))
  )));
  const { window, openWindow } = await openMenu({ plugins });
  await openWindow();
  const rows = window.findAll("tbody tr");
  expect(rows.length).toBe(32);
  rows.forEach((item, i) => {
    const { name, state, enabled, enabled_next_start } = plugins[i];
    expect(item.findAll(".tag").map((tag) => tag.text()), name).toEqual([PLUGIN_STATES[state].label]);
    const texts = item.findAll("td")[1].findAll("p").map((text) => text.text());
    expect(texts.length, name).toBe(["failed", "needs_restart"].includes(state) + (state === "needs_restart" || enabled !== enabled_next_start));
  });
});

// Caldera decides what a refusal names. The page shows that, all of it and nothing else.
test.each([
  [["blue operation"]],
  [["a blue operation uses it", "something that you cannot see uses it"]],
  [['operation "Test": payload "manx.go-linux"', 'operation "Test": ability "Find <b>files</b>"']],
  [[...Array(20).keys()].map((i) => `agent ${i}: waiting step "x"`).concat("and 7 more")],
])("a plugin that is in use is not changed, and the page says what uses it as Caldera says it: %j", async (reasons) => {
  for (const label of ["Turn off", "Reload"]) {
    const { $api, window, click, openWindow, message } = await openMenu({
      change: () => refuse(409, { error: "The plugin is in use", details: { reasons } }),
    });
    await openWindow();
    const before = row(window, "access");
    await click(`${label}: access`);
    await click(label);
    expect(message().find("p").text()).toBe('"access" was not changed. The plugin is in use.');
    expect(message().findAll("li").map((item) => item.text())).toEqual(reasons);
    expect(row(window, "access")).toBe(before);
    // It does not ask for the operations or agents itself
    const asked = $api.get.mock.calls.map(([url]) => url);
    expect(asked.filter((url) => !/\/(plugins|health|config\/main)$/.test(url))).toEqual([]);
  }
});

test.each([
  ["Turn on", "compass", { enabled: false, state: "failed", enabled_next_start: false }, 500, /failed to start.*It could not be started:/],
  ["Reload", "access", { enabled: false, state: "needs_restart", live: [] }, 500, /needs a restart.*Caldera has to be restarted, because:/],
  ["Turn off", "access", { enabled: false, state: "needs_restart", live: [] }, 200, /needs a restart.*Caldera has to be restarted, because:/],
  ["Turn off at next start", "atomic", { enabled: true, state: "needs_restart" }, 200, /needs a restart.*Caldera has to be restarted, because:/],
])("%s: %s keeps its reasons in the list, until its state changes", async (label, name, now, status, text) => {
  const reasons = ["first reason", "second reason"];
  const plugins = makePlugins();
  const change = (plugin) => {
    if (status === 200) return { ...now, reasons };
    Object.assign(plugin, now);
    return refuse(500, { error: "Failed", details: { state: now.state, reasons } });
  };
  const { window, click, openWindow, message } = await openMenu({ plugins, change });
  const shown = () => window.findAll("tbody tr").find((item) => item.text().startsWith(name)).findAll("li").map((item) => item.text());
  await openWindow();
  await click(`${label}: ${name}`);
  await click(label);
  await click("Close");
  await openWindow();
  expect(message().exists()).toBe(false);
  expect(row(window, name)).toMatch(text);
  expect(shown()).toEqual(reasons);

  // Somebody else turned it on, and later it failed again for a reason that this window does not know
  const plugin = plugins.find((item) => item.name === name);
  for (const state of ["on", now.state]) {
    Object.assign(plugin, { state });
    await click("Close");
    await openWindow();
    expect(shown()).toEqual([]);
  }
});

test("the reasons for a new state are not shown for the old one, when the list could not be loaded again", async () => {
  const plugins = [makePlugin("emu", "failed", all, { enabled: false })];
  const { $api, window, click, openWindow } = await openMenu({
    plugins,
    change: () => {
      $api.get.mockRejectedValue(new Error("no answer"));
      return refuse(500, { error: "Failed", details: { state: "needs_restart", reasons: ["new reason"] } });
    },
  });
  await openWindow();
  await click("Turn on: emu");
  await click("Turn on");
  await click("Close");
  await openWindow();
  expect(row(window, "emu")).toMatch(/failed to start.*The server log says why/);
  expect(row(window, "emu")).not.toContain("new reason");
});

test("the window should have no accessibility violations", async () => {
  const { window, click, openWindow } = await openMenu({ change: () => refuse(409, inUse) });
  const check = async () => expect(await axe(window.element, { rules: { region: { enabled: false } } })).toHaveNoViolations();
  await openWindow();
  await check();
  await click("Turn off: access");
  await check();
  await click("Turn off");
  await check();
});
