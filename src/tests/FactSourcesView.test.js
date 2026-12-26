import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { axe, toHaveNoViolations } from "jest-axe";
import { vi } from "vitest";
import { useSourceStore } from "../stores/sourceStore";
import FactSourcesView from "../views/FactSourcesView.vue";

expect.extend(toHaveNoViolations);
const wrapper = mount(FactSourcesView);
// Known faults of the page: the source list has no label.
// Change test.fails to test when they are fixed.
test.fails("FactSourcesView should have no accessibility violations", async () => {
  const results = await axe(wrapper.element, {
    // Set axe rules: https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md
    rules: {
      region: { enabled: false },
    },
  });
  expect(results).toHaveNoViolations();
});

async function openPage(refuses) {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const chosen = { id: "s-1", name: "Chosen", facts: [], rules: [], relationships: [] };
  const change = async () => { if (refuses) throw new Error("refused"); };
  const $api = { get: async (url) => ({ data: url.endsWith("/sources") ? [chosen] : [] }), post: change, delete: change };
  const plugins = [createTestingPinia({ createSpy: vi.fn, stubActions: false })];
  const page = mount(FactSourcesView, { global: { plugins, provide: { $api } } });
  const store = useSourceStore();
  await flushPromises();
  store.selectSource(chosen);
  await flushPromises();
  const press = async (label) => {
    await page.findAll("button").find((button) => button.text() === label).trigger("click");
    await flushPromises();
  };
  return { page, store, chosen, press };
}

test.each(["New Source", "Delete Source"])("the chosen source stays, with what is typed in it, when the server refuses: %s", async (label) => {
  const { page, store, chosen, press } = await openPage(true);
  store.selectedSource.name = "Typed";
  await press(label);
  expect(store.selectedSource).toEqual({ ...chosen, name: "Typed" });
  expect(store.hasUnsavedChanges).toBe(true);
  expect(page.text()).toContain("Download Report");
});

test("no source is chosen after the chosen one is deleted", async () => {
  const { page, store, press } = await openPage(false);
  await press("Delete Source");
  expect(store.selectedSource).toEqual({});
  expect(page.text()).not.toContain("Download Report");
});
