import { createPinia, setActivePinia } from "pinia";
import { vi } from "vitest";

// Somebody saves, goes on, saves again or opens another object. The server can refuse a save, and its answers come at any time
// and in any order. When all of them are there, a page without changes says so and shows what somebody else saves next.
// Otherwise the next save would undo that without a word. What was typed and not saved is still there.
// The test finds the stores that tell unsaved changes, and their actions, itself. It tries every order of the steps below.
const stores = Object.entries(import.meta.glob("../stores/*.js", { eager: true })).flatMap(([file, module]) => {
  const use = Object.values(module).find((item) => typeof item === "function" && item.$id);
  setActivePinia(createPinia());
  return use && "hasUnsavedChanges" in use() ? [[file.match(/(\w+)\.js$/)[1], use]] : [];
});

const STEPS = {
  change: (page) => page.change(),
  save: (page) => page.save(),
  "a save that the server refuses": (page) => page.save(true),
  "open the other one": (page) => page.toggle(),
  "read the list": (page) => page.read(),
  "first answer": (page) => page.answer(0),
  "last answer": (page) => page.answer(-1),
};
// After the first change and its save. All orders of up to this many steps are in these, as the last steps can do nothing.
const LENGTH = 4;
const makeOrders = (length) => (length ? makeOrders(length - 1).flatMap((order) => Object.keys(STEPS).map((step) => [...order, step])) : [["change", "save"]]);

const IDS = ["one", "two"];
const copy = (value) => JSON.parse(JSON.stringify(value));
const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };

function openPage(use) {
  setActivePinia(createPinia());
  const store = use();
  const findAction = (start) => Object.keys(store).find((name) => name.startsWith(start) && typeof store[name] === "function");
  const [get, select, save] = ["get", "select", "save"].map(findAction);
  const server = IDS.map((id) => ({ id, adversary_id: id, name: "start", description: "", objective: "", facts: [], rules: [], relationships: [], atomic_ordering: [] }));
  const waiting = [];
  let made = 0;
  // Like the real server it adds a field to what it stores. The answer is what it has at that moment.
  let isRefused = false;
  const change = (url, body) => new Promise((resolve, reject) => {
    if (isRefused) {
      waiting.push(() => reject(new Error("refused")));
      return;
    }
    const index = server.findIndex(({ id }) => url.endsWith(`/${id}`));
    server[index] = { ...server[index], ...copy(body), added: server[index].added ?? (made += 1) };
    const data = copy(server[index]);
    waiting.push(() => resolve({ status: 200, data }));
  });
  const $api = { get: async () => ({ data: copy(server) }), put: change, patch: change };
  const listName = Object.keys(store.$state).find((name) => Array.isArray(store[name]) && get.toLowerCase().endsWith(name.toLowerCase()));
  const selectedName = Object.keys(store.$state).find((name) => name.startsWith("selected") && !Array.isArray(store[name]));
  let open = 0;
  // By object: what was typed last and is not saved
  const typed = {};
  return {
    typed,
    store,
    server,
    isWaiting: () => waiting.length > 0,
    shown: () => store[selectedName],
    async read() {
      await store[get]($api);
      store.followList();
    },
    async choose(index) {
      open = index;
      if (store[selectedName].id !== IDS[index]) store[select](store[listName].find(({ id }) => id === IDS[index]));
    },
    toggle() { return this.choose(1 - open); },
    change() {
      made += 1;
      typed[IDS[open]] = store[selectedName].name = `text ${made}`;
    },
    save(refuses = false) {
      isRefused = refuses;
      if (!refuses) delete typed[IDS[open]];
      store[save]($api).catch(() => {});
    },
    answer: (at) => waiting.splice(at, 1)[0]?.(),
  };
}

// What is wrong after these steps, if anything
async function findFault(use, order) {
  const page = openPage(use);
  await page.read();
  await page.choose(0);
  for (const step of order) {
    await STEPS[step](page);
    await settle();
  }
  while (page.isWaiting()) {
    page.answer(0);
    await settle();
  }
  for (const [index, id] of IDS.entries()) {
    await page.choose(index);
    if (id in page.typed) {
      if (page.shown().name !== page.typed[id]) return "typed text is gone";
      continue;
    }
    if (page.store.hasUnsavedChanges) return "saved changes count as unsaved";
    if (page.shown().name !== page.server[index].name) return "an older state is shown";
    page.server[index].name = "from somebody else";
    await page.read();
    if (page.shown().name !== "from somebody else") return "does not follow the server";
  }
  return undefined;
}

// Older than this test. An entry has to go when its store is repaired.
const known = {
  adversaryStore: ["an older state is shown", "saved changes count as unsaved", "typed text is gone"],
};

test.each(stores)("%s knows what is saved, however the answers come", async (name, use) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const faults = {};
  for (const order of makeOrders(LENGTH)) {
    const fault = await findFault(use, order);
    if (fault) (faults[fault] ??= []).push(order.join(", "));
  }
  expect(Object.keys(faults).sort()).toEqual(expect.arrayContaining(known[name] ?? []));
  known[name]?.forEach((fault) => delete faults[fault]);
  // The shortest example of each
  const examples = Object.fromEntries(Object.entries(faults).map(([fault, orders]) => [fault, `${orders.length} orders, such as: ${orders.sort((a, b) => a.length - b.length)[0]}`]));
  expect(examples).toEqual({});
}, 120000);

test("the stores were found", () => {
  // As many as today. Lower it only with a reason.
  expect(stores.map(([name]) => name)).toEqual(expect.arrayContaining(["adversaryStore", "sourceStore"]));
});
