import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";

import { useCoreDisplayStore } from "../stores/coreDisplayStore";
import { explore, fileOf, isChange, prepare, views } from "./explore";

// A person has to see when the server could not do something, and why. Otherwise a page says "done" after a refused change,
// or "there is none" for a list that it could not read. The test finds the pages, their buttons and their requests itself.
// It lets each request fail with a reason of its own and looks for this reason on the page.

const { messages } = vi.hoisted(() => ({ messages: [] }));
vi.mock("bulma-toast", () => ({ toast: ({ message, type }) => messages.push(`${type}: ${message.textContent ?? message}`) }));

// The charts of the home page do not wait for their requests, so nobody catches the error. The test sees that nothing is shown.
const others = process.listeners("unhandledRejection");
beforeAll(() => {
  prepare();
  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", (error, promise) => /^Reason \d+\.$/.test(error?.message) || others.forEach((listener) => listener(error, promise)));
});
afterAll(() => {
  process.removeAllListeners("unhandledRejection");
  others.forEach((listener) => process.on("unhandledRejection", listener));
});

// The changes that the code of the pages can ask for: "PATCH /api/v2/agents/${...}"
const CHANGE = /\$api\s*\.(post|put|patch|delete)\(\s*(["'`])(.+?)\2/g;
const codes = import.meta.glob(["../**/*.vue", "../stores/*.js", "../utils/*.js"], { eager: true, query: "?raw", import: "default" });
const written = Object.values(codes).flatMap((code) => [...code.matchAll(CHANGE)]
  .map(([, method, , url]) => `${method.toUpperCase()} ${url.replace(/\$\{(?:[^{}]|\{[^}]*\})*\}/g, "*")}`));

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
// "POST operations/*/potential-links": every second word is the name of one object, except in "agents/kill/the-agent"
const nameRequest = (method, url) => {
  const words = url.replace(/^\/(api\/v2\/)?/, "").replace("agents/kill", "agents-kill").split("?")[0].split("/");
  return `${method} ${words.map((word, index) => (index % 2 ? "*" : word)).join("/")}`;
};

let count = 0;
function makeError() {
  const reason = `Reason ${(count += 1)}.`;
  return { reason, error: Object.assign(new Error(reason), { response: { status: 400, data: { error: reason } } }) };
}
const isShown = (reason) => [document.body.textContent, ...messages].some((text) => text.includes(reason));

// The pages below are older than this test and keep the reason for themselves. An entry has to go when its page is repaired.
// "part: request" when the button is not in the file of the page itself.
const silentAbility = ["CreateEditAbility: PATCH abilities/*", "CreateEditAbility: POST abilities"];
const silentChanges = {
  AbilitiesView: silentAbility,
  AdversariesView: silentAbility,
  // This one only asks for the list of files
  ExfilledFilesView: ["POST api/*"],
  LoginView: ["POST enter"],
  OperationsView: [
    // This one only asks for a report
    "DownloadModal: POST operations/*/event-logs",
    // An operation that runs again
    "POST operations",
  ],
};
// A window that closes, or a green message, says that the change was made. These parts are older, too.
const claimedChanges = {
  AdversariesView: ["CreateEditAbility: PATCH abilities/*"],
  // Closes also without the report
  OperationsView: ["DownloadModal: POST operations/*/event-logs"],
};
const silentLists = {
  AbilitiesView: ["GET abilities"],
  AdversariesView: ["GET abilities", "GET adversaries", "GET objectives"],
  App: ["GET config/*", "GET health", "GET plugins"],
  ContactsView: ["GET contactlist", "GET contacts"],
  ExfilledFilesView: ["GET config/*", "GET operations", "POST api/*"],
  FactSourcesView: ["GET sources"],
  HomeView: ["GET abilities", "GET adversaries", "GET agents", "GET config/*", "GET operations"],
  ObfuscatorsView: ["GET obfuscators"],
  OperationsView: ["GET agents", "GET obfuscators"],
  PayloadsView: ["GET payloads"],
  PlannersView: ["GET planners"],
  PluginView: ["GET plugin/*/gui"],
  SchedulesView: ["GET agents", "GET obfuscators", "GET schedules"],
  SettingsView: ["GET config/*"],
};

const silentWindows = {
  AbilitiesView: ["GET abilities", "GET payloads"],
  AdversariesView: ["GET abilities", "GET adversaries", "GET objectives", "GET payloads"],
  AgentsView: ["GET abilities", "GET config/*"],
  App: ["GET plugins"],
  OperationsView: [
    "GET abilities", "GET adversaries", "GET agents", "GET obfuscators", "GET objectives", "GET operations",
    // The scores of the facts in the output window. It shows those that the page has, and asks again by itself.
    "GET operations/*/links/*",
    "GET operations/*/links/*/result", "GET operations/*/steps", "GET planners", "GET sources",
  ],
  SchedulesView: ["GET adversaries", "GET agents", "GET obfuscators", "GET objectives", "GET planners", "GET sources"],
};

const changes = new Set();
const sent = new Set();
test.each(Object.keys(views))("%s says why a change was refused", async (file) => {
  const silent = new Set();
  let refused = [];
  const refuse = (method, url) => {
    if (method === "GET") return undefined;
    const { reason, error } = makeError();
    sent.add(`${method} ${url}`);
    const request = nameRequest(method, url);
    // A page repeats its question for changes by itself, and shows why the last one failed
    if (!isChange(method, url)) refused = refused.filter((other) => other.request !== request);
    refused.push({ request, reason });
    return error;
  };
  const look = (element) => {
    // Two windows of a page can ask for the same change
    const part = nameOf((element && fileOf(element)) ?? file);
    refused.forEach(({ request: name }) => {
      const request = part === nameOf(file) ? name : `${part}: ${name}`;
      changes.add(`${nameOf(file)} ${request}`);
      // One click can ask for the same change of several objects, and one of the reasons is enough
      if (!refused.some((other) => other.request === name && isShown(other.reason))) silent.add(request);
    });
    refused = [];
  };
  // Also from the end, because a window has its last button there, and with a text in every field, because some buttons wait for one
  await explore(views[file], look, undefined, { refuse });
  await explore(views[file], look, undefined, { refuse, isFromTheEnd: true });
  await explore(views[file], look, undefined, { refuse, later: (path, data) => data });
  // With every field filled in, and with an operation in another state, because each state has its own buttons
  for (const state of ["running", "paused", "finished"]) {
    const answer = (path, data) => JSON.parse(JSON.stringify(data), (key, value) => (key === "state" && value === "running" ? state : value));
    await explore(views[file], look, undefined, { refuse, answer, isFilledIn: true });
    await explore(views[file], look, undefined, { refuse, answer, isFilledIn: true, isFromTheEnd: true });
  }
  expect([...silent].sort()).toEqual(silentChanges[nameOf(file)] ?? []);
}, 300000);

const kept = new Set();
test.each(Object.keys(views))("%s does not say that a refused change was made", async (file) => {
  const claimed = new Set();
  let refused = [];
  let open = [];
  const refuse = (method, url) => {
    if (method === "GET") return undefined;
    refused.push(nameRequest(method, url));
    return makeError().error;
  };
  const look = async (element) => {
    const isClosed = open.some((window) => window.contains(element) && !(window.isConnected && window.matches(".is-active")));
    const isClaimed = isClosed || messages.some((text) => text.startsWith("is-success: "));
    refused.forEach((request) => {
      const name = `${element ? nameOf(fileOf(element) ?? file) : nameOf(file)}: ${request}`;
      if (isClaimed) claimed.add(name);
      else if (open.some((window) => window.contains(element))) kept.add(name);
    });
    refused = [];
    messages.splice(0);
    // Opens every window again that a click has closed
    Object.values(useCoreDisplayStore().modals).forEach((windows) => Object.keys(windows).forEach((name) => {
      if (typeof windows[name] === "boolean") windows[name] = true;
    }));
    await flushPromises();
    open = [...document.body.querySelectorAll(".modal.is-active")];
  };
  for (const isFromTheEnd of [false, true]) await explore(views[file], look, undefined, { refuse, isFilledIn: true, isFromTheEnd });
  expect([...claimed].sort()).toEqual(claimedChanges[nameOf(file)] ?? []);
}, 300000);

const lists = new Set();
test.each(Object.keys(views))("%s says which list it could not read", async (file) => {
  const requests = new Set();
  await explore(views[file], () => {}, undefined, { isOnlyOpened: true, refuse: (method, url) => { requests.add(nameRequest(method, url)); } });
  const silent = [];
  for (const request of requests) {
    lists.add(`${nameOf(file)} ${request}`);
    const { reason, error } = makeError();
    let wasShown = false;
    await explore(views[file], () => { wasShown = isShown(reason); }, undefined, {
      isOnlyOpened: true, refuse: (method, url) => (nameRequest(method, url) === request ? error : undefined),
    });
    if (!wasShown) silent.push(request);
  }
  expect(silent.sort()).toEqual(silentLists[nameOf(file)] ?? []);
}, 300000);

// The windows of a page ask for their lists when they open
const opened = new Set();
test.each(Object.keys(views))("%s says which list of a window it could not read", async (file) => {
  const silent = new Set();
  let isPageOpen = false;
  let refused = [];
  const refuse = (method, url) => {
    if (!isPageOpen || method !== "GET") return undefined;
    const { reason, error } = makeError();
    refused.push({ request: nameRequest(method, url), reason });
    return error;
  };
  await explore(views[file], (element) => {
    if (element && document.body.querySelector(".modal.is-active")) {
      refused.forEach(({ request, reason }) => {
        opened.add(`${nameOf(file)} ${request}`);
        if (!isShown(reason)) silent.add(request);
      });
    }
    refused = [];
    isPageOpen = true;
  }, undefined, { refuse });
  expect([...silent].sort()).toEqual(silentWindows[nameOf(file)] ?? []);
}, 300000);

test("every change that the pages can ask for was sent", () => {
  const patterns = [...new Set(written)];
  const wasSent = (pattern) => [...sent].some((request) => new RegExp(`^${pattern.split("*").map((part) => part.replace(/[/.?]/g, "\\$&")).join("[^/]*")}$`).test(request));
  // As many as today. Lower it only with a reason.
  expect(patterns.length).toBeGreaterThanOrEqual(31);
  // Each address is written where it is asked for, so none is missing here
  expect(written.length).toBe(Object.values(codes).join("\n").match(/\$api\s*\.(post|put|patch|delete)\(/g).length);
  expect(patterns.filter((pattern) => !wasSent(pattern))).toEqual([]);
});

test("the requests were found", () => {
  // As many as today. Lower it only with a reason.
  expect(kept.size).toBeGreaterThanOrEqual(10);
  expect(changes.size).toBeGreaterThanOrEqual(46);
  // 46 when closed windows asked for their lists, too. Now these are counted when their window is open.
  expect(lists.size).toBeGreaterThanOrEqual(34);
  expect(opened.size).toBeGreaterThanOrEqual(26);
  expect([...changes]).toContain("OperationsView POST operations/*/potential-links");
});
