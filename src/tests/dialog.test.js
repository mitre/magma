import { flushPromises, mount } from "@vue/test-utils";
import { h, ref } from "vue";

import { useDialog } from "../utils/dialog";

const makeWindow = (isOpen) => ({
  setup() {
    const card = ref(null);
    useDialog(card, () => isOpen.value, () => { isOpen.value = false; });
    return () => h("div", { ref: card }, h("button", "Close"));
  },
});

test("Escape closes only the window that lies on top", async () => {
  const [below, above] = [ref(true), ref(false)];
  const wrapper = mount({ render: () => [h(makeWindow(below)), h(makeWindow(above))] }, { attachTo: document.body });
  above.value = true;
  await flushPromises();
  const press = async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushPromises();
  };
  await press();
  expect([below.value, above.value]).toEqual([true, false]);
  await press();
  expect([below.value, above.value]).toEqual([false, false]);
  wrapper.unmount();
});

test.each([["an item of an open menu", false], ["the button of the menu when its item is hidden by then", true]])("the focus goes back to %s", async (name, isHidden) => {
  const isOpen = ref(false);
  const menu = () => h("div", { class: "dropdown" }, [
    h("div", { class: "dropdown-trigger" }, h("button", { id: "trigger" })),
    h("div", { class: "dropdown-menu" }, h("button", { id: "item", onClick: () => { isOpen.value = true; } })),
  ]);
  const wrapper = mount({ render: () => [menu(), h(makeWindow(isOpen))] }, { attachTo: document.body });
  const item = document.getElementById("item");
  item.focus();
  item.click();
  await flushPromises();
  expect(document.activeElement.textContent).toBe("Close");
  // There is no layout here. A button that is switched off cannot take the focus either.
  item.disabled = isHidden;
  isOpen.value = false;
  await flushPromises();
  expect(document.activeElement.id).toBe(isHidden ? "trigger" : "item");
  wrapper.unmount();
});
