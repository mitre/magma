import { createTestingPinia } from "@pinia/testing";
import { flushPromises, mount } from "@vue/test-utils";
import { vi } from "vitest";
import { useCoreStore } from "../stores/coreStore";
import { PLUGIN_STATES } from "../utils/pluginUtil";
import PluginView from "../views/PluginView.vue";
import { findRule, readRules } from "./styleRules";

// What is on the pages of the plugins is not the subject here
vi.mock("vue", async (importOriginal) => ({ ...(await importOriginal()), defineAsyncComponent: () => ({ template: "<h2>Newer plugin</h2>" }) }));

// An older plugin has no component, only a page that the server sends
const older = "older";
const $api = { get: vi.fn() };
beforeEach(() => { $api.get.mockReset().mockResolvedValue({ data: "<h2>Older plugin</h2>" }); });

test("the page of an older plugin comes from the server of the web interface", async () => {
  const wrapper = mount(PluginView, { props: { pluginName: older }, global: { provide: { $api } }, attachTo: document.body });
  await flushPromises();
  expect($api.get.mock.calls).toEqual([["/plugin/older/gui"]]);
  expect(wrapper.find("#legacyContainer h2").text()).toBe("Older plugin");
  wrapper.unmount();
});

test("an address without a plugin says so, and does not speak of an older page", async () => {
  $api.get.mockRejectedValue(new Error("404"));
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  const wrapper = mount(PluginView, { props: { pluginName: "nobody" }, global: { provide: { $api } }, attachTo: document.body });
  await flushPromises();
  expect(wrapper.text()).toContain("Error finding plugin UI.");
  expect(wrapper.text()).not.toContain("legacy");
  wrapper.unmount();
});

// The page of a plugin can be opened by its address when the plugin does not run. The menu reads the list of plugins, before
// or after that. The test finds the plugins next to magma that have a page, and the states of a plugin, itself.
const folderOf = (file) => file.split("/")[3];
const hooks = Object.keys(import.meta.glob(["../../../*/hook.py", "!../../hook.py"])).map(folderOf);
const found = Object.keys(import.meta.glob("../../../*/gui/views/*.vue")).map(folderOf).filter((name) => hooks.includes(name));
const plugins = [...new Set([older, ...found])];
const states = Object.keys(PLUGIN_STATES).flatMap((state) => [true, false].map((enabled) => ({ state, enabled })));
const off = "This plugin is off.";

function open(pluginName, list) {
  const plugins = [createTestingPinia({ createSpy: vi.fn })];
  const show = (list) => { useCoreStore().availablePlugins = list; };
  if (list) show(list);
  const wrapper = mount(PluginView, { props: { pluginName }, global: { provide: { $api }, plugins }, attachTo: document.body });
  return { wrapper, show };
}

// Skipped when magma is not in the plugins folder of Caldera
test.skipIf(!hooks.length)("the pages of the plugins are found", () => {
  expect(found.length).toBeGreaterThan(0);
});

test.each(plugins)("the page of the plugin %s says when the plugin is off", async (name) => {
  for (const { state, enabled } of states) {
    const list = [{ name: "another", enabled: !enabled, state: "on" }, { name, enabled, state }];
    for (const isListFirst of [true, false]) {
      if (!enabled && name === older) $api.get.mockRejectedValue(new Error("404"));
      const { wrapper, show } = open(name, isListFirst && list);
      if (!isListFirst) show(list);
      await flushPromises();
      expect([state, wrapper.text() === off]).toEqual([state, !enabled]);

      // Somebody turns it on
      $api.get.mockResolvedValue({ data: "<h2>Older plugin</h2>" });
      show([{ name, enabled: true, state: "on" }]);
      await flushPromises();
      expect(wrapper.text()).not.toContain(off);
      expect(wrapper.findAll("h2").at(-1).text()).toBe(name === older ? "Older plugin" : "Newer plugin");
      wrapper.unmount();
    }
  }
});

// The plugin decides how wide its page is. A wide one scrolls in its frame, and so does what is placed freely in it, such as the
// words for a screen reader. The menu and the tabs stay where they are.
const { rules } = readRules(["overflow-x", "position"]);
test.each(found)("the page of the plugin %s scrolls by itself", async (name) => {
  const { wrapper } = open(name, [{ name, enabled: true, state: "on" }]);
  await flushPromises();
  const frame = wrapper.find("h2").element.parentElement;
  expect(["overflow-x", "position"].map((property) => findRule(rules, frame, property)?.value)).toEqual(["auto", "relative"]);
  wrapper.unmount();
});
