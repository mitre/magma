import { flushPromises, mount } from "@vue/test-utils";
import { vi } from "vitest";
import { createRouter, createMemoryHistory } from "vue-router";

import OperationResults from "@/components/operations/results/OperationResults.vue";
import routerSource from "@/router.js?raw";
import { pluginPath } from "@/utils/pluginUtil";
import operationAnswer from "./fixtures/operationAnswer.json";
import stepsAnswer from "./fixtures/stepsAnswer.json";

// Type: an id or a name with a sign such as "/", "?" or "#" changes the address that it is put into. The test finds the
// addresses of the pages in their sources.
const sources = import.meta.glob(["../**/*.{vue,js}", "!../plugins/**", "!./**"], { query: "?raw", import: "default", eager: true });
const addresses = Object.entries(sources).flatMap(([file, source]) => [...source.matchAll(/`\/[^`]*\$\{[^`]*`/g)].map(([address]) => ({ file, address })));

// These are older than this test. An entry has to go when its file is repaired.
const older = [
  "../components/agents/DeployModal.vue", "../stores/abilityStore.js", "../stores/adversaryStore.js", "../stores/agentStore.js", "../stores/coreStore.js",
  "../stores/operationStore.js", "../stores/schedulesStore.js", "../stores/sourceStore.js", "../views/FactSourcesView.vue",
];

// The server takes everything behind these as the way to one file, with a "/" between the names. See ExfilledFilesView.test.js.
const ways = ["`/api/v2/exfil_files/"];
const isWhole = (address, value) => value.startsWith("encodeURIComponent(") || (value.startsWith("encodePath(") && ways.some((way) => address.startsWith(`${way}\${`)));

test("a value in an address stays one part of it", () => {
  // As many as today. Lower it only with a reason.
  expect(addresses.length).toBeGreaterThanOrEqual(39);
  const wrong = addresses.filter(({ address }) => [...address.matchAll(/\$\{([^}]*)\}/g)].some(([, value]) => !isWhole(address, value)));
  expect([...new Set(wrong.map(({ file }) => file))].sort()).toEqual(older);
});

const NAMES = ["a/b", "../b", "a?b=c", "a#b", "a %2F b", "é ü"];

test.each(NAMES)("the menu leads to the page of the plugin %s", (name) => {
  const [path] = routerSource.match(/\/plugins\/:\w+/);
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path, component: {} }, { path: "/:other(.*)*", component: {} }] });
  expect(router.resolve(pluginPath(name))).toMatchObject({ params: { pluginName: name }, query: {}, hash: "" });
});

test.each(NAMES)("the results ask for the operation %s and mark its command", async (id) => {
  const asked = [];
  const answer = (steps) => (url) => {
    asked.push(url);
    return Promise.resolve({ data: url.endsWith("/steps") ? steps : { detection: { state: "detected" } } });
  };
  const steps = structuredClone(stepsAnswer);
  steps.operation.id = id;
  const operation = { ...structuredClone(operationAnswer), id };
  const run = steps.steps.flatMap(({ runs }) => runs)[0];
  const link = operation.chain.find((other) => other.id === run.link_id);
  run.link_id = link.id = id;
  const $api = { get: vi.fn(answer(steps)), put: vi.fn(answer(steps)) };
  const wrapper = mount(OperationResults, { props: { operation }, global: { provide: { $api } } });
  await flushPromises();
  const box = wrapper.find("fieldset input");
  await box.setValue(!box.element.checked);
  await flushPromises();
  const address = `/api/v2/operations/${encodeURIComponent(id)}`;
  const command = `${address}/links/${encodeURIComponent(id)}`;
  expect(new Set(asked)).toEqual(new Set([`${address}/steps`, command, `${command}/detection`]));
  wrapper.unmount();
});
