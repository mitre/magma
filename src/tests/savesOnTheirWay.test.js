import { createPinia, setActivePinia } from "pinia";
import { vi } from "vitest";
import { toRaw } from "vue";

// Somebody saves, goes on, saves again, opens another object, makes a new one or imports one, which is open then. That one can
// have the id of an object that somebody else has deleted. The server can refuse a save or a new object, and its answers come
// at any time and in any order. When all of them are there, a page without changes says so and shows what somebody else saves
// next. Otherwise the next save would undo that without a word. What was typed and not saved is still there.
// The test finds the stores that tell unsaved changes, and their actions, itself. It tries every order of the steps below.
const stores = Object.entries(import.meta.glob("../stores/*.js", { eager: true })).flatMap(([file, module]) => {
  const use = Object.values(module).find((item) => typeof item === "function" && item.$id);
  setActivePinia(createPinia());
  return use && "hasUnsavedChanges" in use() ? [[file.match(/(\w+)\.js$/)[1], use]] : [];
});

const STEPS = {
  change: (page) => page.change(),
  "put the text before it back": (page) => page.putBack(1),
  "put the first text back": (page) => page.putBack(0),
  save: (page) => page.save(),
  "a save that the server refuses": (page) => page.save(true),
  "open the other one": (page) => page.toggle(),
  "open the same one again": (page) => page.select(),
  "make a new one": (page) => page.create(),
  "a new one that the server refuses": (page) => page.create(true),
  "import one": (page) => page.create(false, page.makeFile()),
  "import one that the server refuses": (page) => page.create(true, page.makeFile()),
  "import one with the id of the first, which somebody else has deleted": (page) => page.replaceFirst(),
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
  const [get, select, save, create, remove] = ["get", "select", "save", "create", "delete"].map(findAction);
  const ids = [...IDS];
  const makeObject = (id, fields) => ({ name: "start", description: "", objective: "", facts: [], rules: [], relationships: [], atomic_ordering: [], ...fields, id, adversary_id: id });
  const server = ids.map((id) => makeObject(id));
  const waiting = [];
  let made = 0;
  // Like the real server it adds a field to what it stores. The answer is what it has at that moment.
  let isRefused = false;
  // Whether the import with the id of the first one is on its way
  let isReplacing = false;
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
  const $api = {
    get: async () => ({ data: copy(server) }),
    put: change,
    patch: change,
    post: (url, body) => new Promise((resolve, reject) => {
      if (isRefused) {
        waiting.push(() => reject(new Error("refused")));
        return;
      }
      const id = `new ${ids.length}`;
      ids.push(id);
      server.push(makeObject(id, copy(body)));
      const data = copy(server.at(-1));
      waiting.push(() => resolve({ status: 200, data }));
    }),
    delete: (url) => new Promise((resolve, reject) => {
      if (isRefused) {
        waiting.push(() => reject(new Error("refused")));
        return;
      }
      server.splice(server.findIndex(({ id }) => url.endsWith(`/${id}`)), 1);
      waiting.push(() => resolve({ status: 204 }));
    }),
  };
  const listName = Object.keys(store.$state).find((name) => Array.isArray(store[name]) && get.toLowerCase().endsWith(name.toLowerCase()));
  const selectedName = Object.keys(store.$state).find((name) => name.startsWith("selected") && !Array.isArray(store[name]));
  let open = 0;
  // By object: what was typed last and is not saved
  const typed = {};
  // By object: the first text and the one before the last change
  const older = {};
  const write = (text) => (typed[ids[open]] = store[selectedName].name = text);
  // What is written in the deleted one until the new one is there can go with it, so nothing is
  const isGoing = () => isReplacing && open === 0;
  return {
    typed,
    ids,
    store,
    listName,
    server,
    isWaiting: () => waiting.length > 0,
    shown: () => store[selectedName],
    async read() {
      await store[get]($api);
      store.followList();
    },
    async choose(index) {
      open = index;
      if (store[selectedName].id !== ids[index]) this.select();
    },
    select() { store[select](store[listName].find(({ id }) => id === ids[open])); },
    toggle() { return this.choose(open ? 0 : 1); },
    // As it is in a file, without an id that the server has. The store sends this one, or a copy of the open one
    makeFile: () => makeObject("", { name: `new ${(made += 1)}` }),
    // The store opens the new one, or it gives it to the page, which does so
    async create(refuses = false, file = undefined, api = $api) {
      isRefused = refuses;
      try {
        const answer = await store[create](api, file);
        if (answer) store[select](answer);
        open = ids.indexOf(store[selectedName].id);
      } catch (error) {
        if (!refuses) throw error;
      }
    },
    // The window can be closed before the answer is there, and somebody goes on. It sends no second one until then
    async replaceFirst() {
      if (isReplacing) return;
      isReplacing = true;
      delete typed[ids[0]];
      delete older[ids[0]];
      server[0] = makeObject(ids[0], { name: `new ${(made += 1)}` });
      const data = copy(server[0]);
      const post = () => new Promise((resolve) => { waiting.push(() => { isReplacing = false; resolve({ status: 200, data }); }); });
      await this.create(false, copy(data), { ...$api, post });
    },
    change() {
      if (isGoing()) return;
      const { name } = store[selectedName];
      older[ids[open]] = [older[ids[open]]?.[0] ?? name, name];
      write(`text ${(made += 1)}`);
    },
    putBack(at) {
      if (older[ids[open]] && !isGoing()) write(older[ids[open]][at]);
    },
    save(refuses = false) {
      if (isGoing()) return;
      isRefused = refuses;
      if (!refuses) delete typed[ids[open]];
      store[save]($api).catch(() => {});
    },
    remove(refuses = false) {
      isRefused = refuses;
      return store[remove]($api);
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
    STEPS[step](page);
    await settle();
  }
  while (page.isWaiting()) {
    page.answer(0);
    await settle();
  }
  for (const [index, id] of page.ids.entries()) {
    await page.choose(index);
    if (id in page.typed) {
      if (page.shown().name !== page.typed[id]) return "typed text is gone";
      // It stays also when somebody else saves. If it is what the server has, there is nothing to keep
      if (page.typed[id] !== page.server[index].name) {
        page.server[index].name = "from somebody else";
        await page.read();
        if (page.shown().name !== page.typed[id]) return "typed text is gone";
        continue;
      }
    }
    if (page.store.hasUnsavedChanges) return "saved changes count as unsaved";
    if (page.shown().name !== page.server[index].name) return "an older state is shown";
    page.server[index].name = "from somebody else";
    await page.read();
    if (page.shown().name !== "from somebody else") return "does not follow the server";
  }
  return undefined;
}

test.each(stores)("%s knows what is saved, however the answers come", async (name, use) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const faults = {};
  for (const order of makeOrders(LENGTH)) {
    const fault = await findFault(use, order);
    if (fault) (faults[fault] ??= []).push(order.join(", "));
  }
  // With the shortest example of each
  const examples = Object.entries(faults).map(([fault, orders]) => `${fault}: ${orders.sort((a, b) => a.length - b.length)[0]}`);
  expect(Object.fromEntries(Object.entries(faults).map(([fault, orders]) => [fault, orders.length])), examples.join("\n")).toEqual({});
}, 300000);

// Somebody can go on writing until the answer is there
test.each(stores.flatMap(([name, use]) => [[name, "before", use], [name, "after", use]]))("%s keeps what was typed %s a new object is asked for", async (name, when, use) => {
  const page = openPage(use);
  await page.read();
  await page.choose(0);
  page.change();
  page.create();
  if (when === "after") page.change();
  page.answer(0);
  await settle();
  expect(page.shown()).toMatchObject({ id: page.ids.at(-1), name: page.server.at(-1).name });
  expect(page.store.hasUnsavedChanges).toBe(false);
  await page.choose(0);
  expect(page.shown()).toMatchObject({ id: IDS[0], name: page.typed[IDS[0]] });
  expect(page.store.hasUnsavedChanges).toBe(true);
});

// The list can be read before the answer is there, and the new one opened from it
test.each(stores)("%s keeps what was typed in a new object before the answer to it", async (name, use) => {
  const page = openPage(use);
  await page.read();
  page.create();
  await page.read();
  await page.choose(page.ids.length - 1);
  page.change();
  page.answer(0);
  await settle();
  expect(page.shown()).toMatchObject({ id: page.ids.at(-1), name: page.typed[page.ids.at(-1)] });
  expect(page.store.hasUnsavedChanges).toBe(true);
});

test.each(stores)("%s keeps what was typed when the server refuses to delete", async (name, use) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const page = openPage(use);
  await page.read();
  await page.choose(1);
  page.change();
  await page.choose(0);
  page.change();
  const answer = expect(page.remove(true)).rejects.toThrow("refused");
  page.answer(0);
  await answer;
  for (const index of [0, 1]) {
    await page.choose(index);
    expect(page.shown()).toMatchObject({ id: IDS[index], name: page.typed[IDS[index]] });
    expect(page.store.hasUnsavedChanges).toBe(true);
  }
});

test.each(stores)("%s does not bring a deleted object back with a late answer to its save", async (name, use) => {
  const page = openPage(use);
  await page.read();
  await page.choose(0);
  page.change();
  page.save();
  page.remove();
  page.answer(-1);
  await settle();
  page.answer(0);
  await settle();
  expect(page.store[page.listName].map(({ id }) => id)).toEqual([IDS[1]]);
  expect(page.store.saves).toEqual({});
});

// The save that is sent last is answered first
test.each(stores)("%s knows what is saved when another object is deleted between two saves", async (name, use) => {
  const page = openPage(use);
  await page.read();
  await page.choose(0);
  page.change();
  page.save();
  await page.choose(1);
  page.remove();
  page.answer(-1);
  await settle();
  await page.choose(0);
  page.change();
  page.save();
  page.answer(-1);
  await settle();
  page.answer(0);
  await settle();
  expect(page.shown().name).toBe(page.server[0].name);
  expect(page.store.hasUnsavedChanges).toBe(false);
});

test.each(stores)("%s keeps the text that is typed while another object is deleted", async (name, use) => {
  const page = openPage(use);
  await page.read();
  await page.choose(0);
  // The deleted one has a change, too
  page.change();
  page.remove();
  await page.choose(1);
  page.change();
  page.answer(0);
  await settle();
  expect(page.shown()).toMatchObject({ id: IDS[1], name: page.typed[IDS[1]] });
  expect(page.store.hasUnsavedChanges).toBe(true);
  // Somebody makes one with the same id: it is a new one
  page.server.push({ ...page.server[0], id: IDS[0], adversary_id: IDS[0], name: "new" });
  await page.read();
  await page.choose(0);
  expect(page.shown().name).toBe("new");
});

test.each(stores)("%s follows somebody else who has put the first state back", async (name, use) => {
  const page = openPage(use);
  const first = copy(page.server[0]);
  await page.read();
  await page.choose(0);
  page.change();
  page.save();
  page.change();
  page.answer(0);
  await settle();
  page.server[0] = first;
  await page.read();
  expect(page.shown().name).toBe(page.typed[IDS[0]]);
  // Takes back what was typed after the save
  page.putBack(1);
  await page.read();
  expect(page.shown().name).toBe(first.name);
});

// Every object and list in it
function findParts(value, parts = new Set()) {
  const raw = toRaw(value);
  if (raw === null || typeof raw !== "object" || parts.has(raw)) return parts;
  parts.add(raw);
  Object.values(raw).forEach((part) => findParts(part, parts));
  return parts;
}

// Otherwise the list, and every other part that shows it, would have what is only typed
test.each(stores)("%s changes nothing in the list before it is saved", async (name, use) => {
  const page = openPage(use);
  const findShared = () => {
    const { [page.listName]: list, ...others } = toRaw(page.store.$state);
    const listed = findParts(list);
    expect(listed.size).toBeGreaterThan(IDS.length);
    return [...findParts(others)].filter((part) => listed.has(part));
  };
  await page.read();
  await page.choose(0);
  expect(findShared()).toEqual([]);
  page.change();
  page.save();
  page.answer(0);
  await settle();
  expect(page.store.hasUnsavedChanges).toBe(false);
  expect(findShared()).toEqual([]);
  page.server[0].name = "from somebody else";
  await page.read();
  expect(page.shown().name).toBe("from somebody else");
  expect(findShared()).toEqual([]);
});

test("the stores were found", () => {
  // As many as today. Lower it only with a reason.
  expect(stores.map(([name]) => name)).toEqual(expect.arrayContaining(["adversaryStore", "sourceStore"]));
});
