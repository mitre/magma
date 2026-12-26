import { createPinia, setActivePinia } from "pinia";
import { vi } from "vitest";

// When the server refuses a change, the store has to pass the error on: a page that is not told says "saved".
// The test finds the stores and their actions itself. An action that only writes to the console is listed here.
const older = "older than this test, its page cannot tell yet";
const silent = {
  "abilityStore.deleteAbility": older,
  "abilityStore.deletePayload": older,
  "abilityStore.saveAbility": older,
  "abilityStore.savePayload": older,
  "adversaryStore.deleteAdversary": older,
  "authStore.logout": "leaves the page in any case",
  "exfilledStore.loadFiles": "reads a list, changes nothing",
  "operationStore.deleteOperation": older,
  "operationStore.downloadOperationInfo": "reads a report, changes nothing",
  "operationStore.rerunOperation": older,
  "operationStore.updateLink": older,
  "operationStore.updateOperation": older,
  "schedulesStore.deleteSchedule": older,
  "sourceStore.createSource": older,
  "sourceStore.deleteSource": older,
  "sourceStore.saveSource": older,
};

const modules = import.meta.glob("../stores/*.js", { eager: true });

function freshStore(useStore) {
  setActivePinia(createPinia());
  const store = useStore();
  if (store.operations) store.operations[store.selectedOperationID] = { name: "x" };
  return store;
}

// Calls every action with a server that refuses each change
async function findActions() {
  const actions = [];
  for (const [file, module] of Object.entries(modules)) {
    for (const useStore of Object.values(module)) {
      const names = Object.entries(freshStore(useStore)).filter(([name, value]) => typeof value === "function" && !/^[$_]/.test(name));
      for (const [name] of names) {
        const store = freshStore(useStore);
        const refusal = new Error("refused");
        const refuse = vi.fn(async () => { throw refusal; });
        const $api = { get: async () => ({ data: [] }), post: refuse, put: refuse, patch: refuse, delete: refuse };
        const item = { id: "x", name: "x", command: "x" };
        const error = await Promise.resolve().then(() => store[name]($api, [item], [item], item)).catch((e) => e);
        if (refuse.mock.calls.length) actions.push({ name: `${file.match(/(\w+)\.js$/)[1]}.${name}`, passesOn: error === refusal });
      }
    }
  }
  return actions;
}

test("a store passes on that the server refused a change", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const actions = await findActions();
  expect(actions.length).toBeGreaterThan(25);
  // Also fails when an entry of the list is no longer needed
  expect(actions.filter(({ passesOn }) => !passesOn).map(({ name }) => name).sort()).toEqual(Object.keys(silent).sort());
});
