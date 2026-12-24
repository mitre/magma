import { createPinia, setActivePinia } from "pinia";
import { vi } from "vitest";

import { serverList } from "../utils/serverList";

// Lists are read again and again, so two requests for the same list can be on their way at once. The answer to the later one
// counts, whichever comes first. The test finds the stores and what they read itself.
const stores = Object.values(import.meta.glob("../stores/*.js", { eager: true })).flatMap((module) => Object.values(module)).filter(({ $id }) => $id);
const isReading = (name) => /^(get|load)/.test(name);

function makeAnswer(word) {
  const item = { id: "same", ability_id: "same", adversary_id: "same", paw: "same", name: "same", last_seen: 0, note: word };
  return { data: Object.assign([item], { access: word }) };
}
function makeApi() {
  const requests = [];
  const ask = () => new Promise((resolve, reject) => requests.push({ resolve, reject }));
  return { requests, $api: { get: ask, post: ask, head: ask } };
}
const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

const cases = stores.flatMap((useStore) => {
  setActivePinia(createPinia());
  return Object.keys(useStore()).filter((name) => isReading(name) && typeof useStore()[name] === "function").map((name) => [`${useStore.$id}: ${name}`, useStore, name]);
});

// These are not read again. An entry has to go when it is not needed.
const known = {
  "auth: getGroup": "the team of a person and the version stay the same until the page is loaded anew",
};
const found = [];
const isOld = {};
test.each(cases)("%s keeps the answer to the last request", async (what, useStore, name) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  setActivePinia(createPinia());
  const store = useStore();
  const { requests, $api } = makeApi();
  const calls = [store[name]($api, "same"), store[name]($api, "same")].map((call) => call?.catch?.(() => {}));
  if (requests.length < 2) return;
  requests[1].resolve(makeAnswer("second"));
  await settle();
  if (!JSON.stringify(store.$state).includes("second")) return;
  found.push(what);
  requests[0].resolve(makeAnswer("first"));
  await Promise.all(calls);
  if (JSON.stringify(store.$state).includes("first")) isOld[what] = true;
  expect(isOld[what] ?? false).toBe(what in known);
});

test("the lists were found", () => {
  // As many as today. Lower it only with a reason.
  expect(found.length).toBeGreaterThanOrEqual(18);
  expect(Object.keys(isOld)).toEqual(Object.keys(known));
});

describe("a list of the server", () => {
  const list = serverList("items", ({ id }) => id);
  const kinds = [["an array", () => []], ["an object", () => ({})]];
  const read = (store, items) => list.read(store, async () => ({ data: items }));
  const show = ({ items }) => Object.values(items).map(({ id, note }) => id + (note ?? ""));

  test.each(kinds)("in %s holds what the server has", async (kind, empty) => {
    const store = { items: empty() };
    await read(store, [{ id: "a" }, { id: "b" }]);
    await read(store, [{ id: "b", note: 2 }, { id: "c" }]);
    expect(show(store)).toEqual(["b2", "c"]);
  });

  test.each(kinds)("in %s keeps what was saved, made or deleted after the request", async (kind, empty) => {
    const store = { items: empty() };
    await read(store, [{ id: "a" }, { id: "b" }]);
    let answer;
    const reading = list.read(store, () => new Promise((resolve) => (answer = resolve)));
    list.keep(store, { id: "a", note: "-saved" });
    list.keep(store, { id: "c", note: "-made" });
    list.drop(store, "b");
    answer({ data: [{ id: "a" }, { id: "b" }] });
    await reading;
    expect(show(store)).toEqual(["a-saved", "c-made"]);
    await read(store, [{ id: "a", note: "-later" }]);
    expect(show(store)).toEqual(["a-later"]);
  });

  test.each(kinds)("in %s does not take a deleted object back from an answer about this one", async (kind, empty) => {
    const store = { items: empty() };
    await read(store, [{ id: "a" }]);
    let answer;
    const reading = list.readOne(store, "a", () => new Promise((resolve) => (answer = resolve)));
    list.drop(store, "a");
    answer({ data: { id: "a" } });
    await reading;
    expect(show(store)).toEqual([]);
  });

  test("tells of an error only when no newer answer is there", async () => {
    const store = { items: [] };
    let refuse;
    const reading = list.read(store, () => new Promise((resolve, reject) => (refuse = reject)));
    await read(store, [{ id: "a" }]);
    refuse(new Error("slow"));
    await expect(reading).resolves.toBeUndefined();
    await expect(list.read(store, () => Promise.reject(new Error("down")))).rejects.toThrow("down");
    expect(show(store)).toEqual(["a"]);
  });
});
