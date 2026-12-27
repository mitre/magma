import { flushPromises, mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { vi } from "vitest";

import SettingsView from "../views/SettingsView.vue";

vi.mock("bulma-toast", () => ({ toast: () => {} }));

// One setting of each kind that the server sends, so that a new kind is tested by adding a value and not a test
const SETTINGS = { text: "a", number: 5, list: ["remote.host.fqdn", "remote.host.ip"], switch: true, nothing: null };

async function open(patch) {
  const $api = { get: vi.fn(async () => ({ data: JSON.parse(JSON.stringify({ ...SETTINGS, plugins: ["demo"] })) })), patch };
  const wrapper = mount(SettingsView, { global: { plugins: [createPinia()], provide: { $api } } });
  await flushPromises();
  const rows = Object.fromEntries(wrapper.findAll("tr").map((row) => [row.find("span").text(), row]));
  return { rows, update: (name) => rows[name].findAll("button").find((button) => button.text() === "Update") };
}

test.each(Object.keys(SETTINGS))("a setting that nobody has changed cannot be sent (%s)", async (name) => {
  const { update } = await open(vi.fn());
  expect(update(name).element.disabled).toBe(true);
});

test.each(Object.keys(SETTINGS))("a value that the server refuses stays in its field (%s)", async (name) => {
  const patch = vi.fn().mockRejectedValue(Object.assign(new Error("refused"), { response: { status: 400, data: { error: "refused" } } }));
  const { rows, update } = await open(patch);
  await rows[name].find("input").setValue("typed");
  await update(name).trigger("click");
  await flushPromises();
  expect(patch).toHaveBeenCalledTimes(1);
  expect(rows[name].find("input").element.value).toBe("typed");
  expect(update(name).element.disabled).toBe(false);
});
