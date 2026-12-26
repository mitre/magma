import { mount } from "@vue/test-utils";

import OperationsView from "@/views/OperationsView.vue";
import { useOperationStore } from "@/stores/operationStore";
import operationAnswer from "./fixtures/operationAnswer.json";

// Operation.States of core. A state that this page does not know yet is shown as the server sends it.
test.each([
  ["running", "Running"], ["run_one_link", "Running One Link"], ["paused", "Paused"], ["cleanup", "Cleaning Up"],
  ["out_of_time", "Out of Time"], ["finished", "Finished"], ["constructor", "constructor"],
])("the control panel names the state %s", (state, words) => {
  const store = useOperationStore();
  store.operations = { "op-1": { ...structuredClone(operationAnswer), id: "op-1", state } };
  store.selectedOperationID = "op-1";
  const wrapper = mount(OperationsView);
  expect(wrapper.find(".control-panel .has-text-success").text()).toBe(words);
  wrapper.unmount();
});

// Type: the end of a list that is cut short reads differently from place to place. The test looks for such ends in all sources.
test("a list that is cut short ends the same way everywhere", () => {
  const sources = import.meta.glob(["../**/*.vue", "../**/*.js", "!../tests/**", "!../plugins/**"], { query: "?raw", import: "default", eager: true });
  const texts = Object.values(sources);
  expect(texts.length).toBeGreaterThanOrEqual(100);
  expect(texts.filter((source) => source.includes("andMore(")).length).toBeGreaterThanOrEqual(5);
  const own = Object.keys(sources).filter((file) => /\}\}? *(and )?more\b/i.test(sources[file]));
  expect(own).toEqual(["../utils/utils.js"]);
});
