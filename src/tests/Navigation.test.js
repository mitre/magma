import { flushPromises, mount } from "@vue/test-utils";
import { axe, toHaveNoViolations } from "jest-axe";
import Navigation from "../components/core/Navigation.vue";
import { createTestingPinia } from "@pinia/testing";

expect.extend(toHaveNoViolations);
// Known fault of the menu: a list that holds other elements than list items.
// Change test.fails to test when it is fixed.
test.fails("Navigation should have no accessibility violations", async () => {
  // Navigation loads its data in an async setup(), which needs a Suspense around it
  const wrapper = mount({ template: "<div><Suspense><Navigation /></Suspense></div>" }, {
    global: {
      components: { Navigation },
      plugins: [createTestingPinia()],
      stubs: ["router-link"],
    },
  });
  await flushPromises();
  const results = await axe(wrapper.element, {
    // Set axe rules: https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md
    rules: {
      region: { enabled: false },
    },
  });
  expect(results).toHaveNoViolations();
});

test.each([
  ["open", false],
  ["collapsed", true],
])("a click on a disabled plugin in the %s menu opens the plugin window", async (_, collapseNavigation) => {
  const coreStore = {
    availablePlugins: [{ name: "running", enabled: true }, { name: "sleeping", enabled: false }],
    userSettings: { collapseNavigation },
  };
  const wrapper = mount({ template: "<div><Suspense><Navigation /></Suspense></div>" }, {
    global: {
      components: { Navigation },
      plugins: [createTestingPinia({ initialState: { coreStore, auth: { group: "RED" } } })],
    },
  });
  await flushPromises();

  // The built pages call this function without "this". The test compiler gives it one, which hides the fault.
  const { setupState } = wrapper.findComponent(Navigation).vm.$;
  const { openPluginWindow } = setupState;
  setupState.openPluginWindow = (name) => openPluginWindow(name);

  const pluginWindow = wrapper.find(".modal");
  expect(pluginWindow.classes()).not.toContain("is-active");

  await wrapper.findAll("p").find((item) => item.text() === "sleeping").trigger("click");

  expect(pluginWindow.classes()).toContain("is-active");
});
