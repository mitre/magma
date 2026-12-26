import { flushPromises, mount } from "@vue/test-utils";
import { useOperationStore } from "@/stores/operationStore";
import OperationsView from "@/views/OperationsView.vue";
import operationAnswer from "./fixtures/operationAnswer.json";

const makeChain = () => ["a", "b", "c"].map((paw) => ({ ...structuredClone(operationAnswer.chain[0]), id: paw, unique: paw, paw }));
const open = () => mount(OperationsView, { attachTo: document.body, global: { stubs: { Graph: true } } });
const rows = () => document.querySelector(".filter-bar").textContent;
test("what the bar was set to is still there after another page, and gone with another operation", async () => {
  const store = useOperationStore();
  store.operations = Object.fromEntries(["one", "two"].map((id) => [id, { ...structuredClone(operationAnswer), id, name: id, state: "finished", chain: makeChain() }]));
  store.selectedOperationID = "one";
  let page = open();
  await flushPromises();
  document.querySelector(".filter-bar [aria-expanded]").click();
  await flushPromises();
  document.querySelector(".filter-bar input[type=checkbox]").click();
  await flushPromises();
  expect(rows()).toContain("1 of 3 commands");
  page.unmount();
  page = open();
  await flushPromises();
  expect(rows()).toContain("1 of 3 commands");
  store.selectedOperationID = "two";
  await flushPromises();
  expect(rows()).toContain("3 of 3 commands");
  page.unmount();
});
