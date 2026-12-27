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
