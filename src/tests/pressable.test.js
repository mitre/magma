import { mount } from "@vue/test-utils";
import { vi } from "vitest";

import { pressable } from "../utils/pressable";

// What a browser does by itself for a button has to be done here for everything else
function open(tag, value) {
  const press = vi.fn();
  const template = `<${tag} v-pressable="value" @click="press"><button>Inside</button></${tag}>`;
  const wrapper = mount({ template, setup: () => ({ press, value }) }, { attachTo: document.body, global: { directives: { pressable } } });
  return { press, wrapper };
}

test.each(["Enter", " "])("the key '%s' presses it once, and not when it was meant for a button inside", async (key) => {
  const { press, wrapper } = open("div");
  expect(wrapper.attributes()).toMatchObject({ role: "button", tabindex: "0" });
  await wrapper.trigger("keydown", { key });
  expect(press).toHaveBeenCalledTimes(1);
  await wrapper.find("button").trigger("keydown", { key });
  await wrapper.trigger("keydown", { key: "a" });
  expect(press).toHaveBeenCalledTimes(1);
  wrapper.unmount();
});

test("a person who may not press it does not come to it", () => {
  const { wrapper } = open("p", false);
  expect(wrapper.attributes("tabindex")).toBeUndefined();
  wrapper.unmount();
});
