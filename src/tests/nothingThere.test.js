import { getActivePinia } from "pinia";
import { vi } from "vitest";

import { explore, prepare, views } from "./explore";

// A page says that there is nothing only after the server has said so, not while it waits and not when it got no answer. What
// the server has said on an earlier visit is no answer for this one. The test finds the pages and their requests itself, and
// also the words: they are there when one answer is empty, and not when it is full.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);
// Some pages do not wait for their requests, so nobody catches the error
const others = process.listeners("unhandledRejection");
const NO_ANSWER = "no answer";
beforeAll(() => {
  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", (error, promise) => error?.message === NO_ANSWER || others.forEach((listener) => listener(error, promise)));
});
afterAll(() => {
  process.removeAllListeners("unhandledRejection");
  others.forEach((listener) => process.on("unhandledRejection", listener));
});

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
// "operations/*/steps": every second word is the name of one object
const nameRequest = (url) => url.replace(/^\/(api\/v2\/)?/, "").split("?")[0].split("/").map((word, index) => (index % 2 ? "*" : word)).join("/");

// The output of a command is text inside of the answer
const encode = (value) => btoa(JSON.stringify(value));
const mapOutput = (data, change) => (typeof data?.result === "string" ? { ...data, result: encode(change(JSON.parse(atob(data.result)))) } : data);
const mapValues = (data, change) => Object.fromEntries(Object.entries(data).map(([key, value]) => [key, change(value)]));
// The server of explore.js knows only the usual lists. The others get one object.
const fill = (data) => (Array.isArray(data) && !data.length ? [{ name: "one" }] : mapOutput(data, (output) => mapValues(output, (text) => text || "text")));
function empty(data) {
  if (Array.isArray(data)) return [];
  if (!data || typeof data !== "object") return data;
  if (typeof data.result === "string") return mapOutput(data, (output) => mapValues(output, () => ""));
  return mapValues(data, (value) => (Array.isArray(value) ? [] : value));
}

function readTexts() {
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode.textContent.trim().replace(/\s+/g, " "));
  return texts;
}

// Everything that the page says while somebody uses it, what it asks for, and what the stores hold in the end. `request` is the
// one that goes `how`. `before` is what the stores hold from an earlier visit.
async function readPage(view, request, how, before) {
  const texts = new Set();
  const requests = new Set();
  let state;
  const isIt = (url) => nameRequest(url) === request;
  const refuse = (method, url) => {
    if (method !== "GET") return new Error("refused");
    requests.add(nameRequest(url));
    if (!isIt(url)) return undefined;
    return { waits: new Promise(() => {}), fails: new Error(NO_ANSWER) }[how];
  };
  const answer = (path, data, url) => (how === "is empty" && isIt(url) ? empty(data) : fill(data));
  const look = () => {
    readTexts().forEach((text) => texts.add(text));
    state = JSON.stringify(getActivePinia().state.value);
  };
  await explore(view, look, undefined, { refuse, answer, state: before && JSON.parse(before) });
  return { texts, requests, state };
}

// The pages below are older than this test. An entry has to go when its page is repaired.
const older = {
  AbilitiesView: ["abilities fails", "abilities waits"],
  // Before the abilities are there, a step can be seen only when somebody opens the window for the import
  AdversariesView: ["abilities fails", "abilities waits", "adversaries fails", "adversaries waits"],
  AgentsView: ["agents fails", "agents waits"],
  // "No report available"
  ContactsView: ["contacts fails", "contacts waits"],
  // The window that takes facts from a profile
  FactSourcesView: ["abilities fails", "abilities waits"],
  SchedulesView: ["schedules fails", "schedules waits"],
};

let count = 0;
test.each(Object.keys(views))("%s does not say too early that there is nothing", async (file) => {
  const full = await readPage(views[file]);
  const wrong = [];
  for (const request of full.requests) {
    const earlier = await readPage(views[file], request, "is empty");
    const none = [...earlier.texts].filter((text) => !full.texts.has(text));
    if (!none.length) continue;
    count += 1;
    for (const how of ["fails", "waits"]) {
      const visits = [await readPage(views[file], request, how), await readPage(views[file], request, how, earlier.state)];
      if (visits.some(({ texts }) => none.some((text) => texts.has(text)))) wrong.push(`${request} ${how}`);
    }
  }
  expect(wrong.sort()).toEqual(older[nameOf(file)] ?? []);
}, 300000);

test("the words were found", () => {
  // As many as today. Lower it only with a reason.
  expect(count).toBeGreaterThanOrEqual(12);
});
