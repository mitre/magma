import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";

// Until the server has said who is there, the page only keeps the room of the menu. Somebody without a session then gets the
// login page, and nothing has been read before it. Each test loads the web interface anew, as a browser does. It finds the
// pages in the router itself.
const NOT_SIGNED_IN = Object.assign(new Error("401"), { response: { status: 401, data: "" } });
const ENDED = "You are not logged in any more.";
const messages = [];
vi.mock("bulma-toast", () => ({ toast: ({ message }) => { messages.push(message.textContent); } }));

// The router asks who is there, and once more after it has chosen another page. It waits until answerSession() is called.
let answerSession;
let isSignedIn;
const head = () => new Promise((resolve, reject) => { answerSession = () => (isSignedIn ? resolve() : reject(NOT_SIGNED_IN)); });
async function answer() {
  while (answerSession) {
    const send = answerSession;
    answerSession = undefined;
    send();
    await flushPromises();
  }
}
vi.mock("axios", () => ({ default: { create: () => ({ head: () => head() }) } }));

let app;
let server;
const { all, pages } = await import("./wholeApp");
const addresses = [...pages, "/login", "/plugins/demo", "/no-such-page"];

// Opens an address in a new browser window. The session is not yet known then. The server refuses every request without one.
async function load(address) {
  vi.resetModules();
  window.history.replaceState(null, "", address);
  const parts = await import("./wholeApp");
  const { createPinia, setActivePinia } = await import("pinia");
  parts.prepareApp();
  server = parts.makeServer();
  Object.entries(server.$api).forEach(([method, ask]) => {
    server.$api[method] = (url, ...given) => { const answer = ask(url, ...given); return isSignedIn ? answer : answer.then(() => { throw NOT_SIGNED_IN; }); };
  });
  const pinia = createPinia();
  setActivePinia(pinia);
  const { default: router } = await import("../router.js");
  app = { router, wrapper: parts.mountApp(server, pinia) };
  await flushPromises();
}
// What stands at the place of the menu
const findPlace = () => all(".menu-room, #navigation").map((element) => (element.id === "navigation" ? "menu" : "room"));

beforeEach(() => { messages.length = 0; answerSession = undefined; });
afterEach(() => {
  app?.wrapper.unmount();
  app = null;
  document.body.innerHTML = "";
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("the pages were found", () => expect(pages.length).toBeGreaterThanOrEqual(14));

test.each(addresses)("without a session %s leads to the login page, and nothing is read or said", async (address) => {
  isSignedIn = false;
  await load(address);
  expect([findPlace(), server.requests, messages]).toEqual([["room"], [], []]);
  await answer();
  expect(app.router.currentRoute.value.path).toBe("/login");
  expect(all("#login").length).toBe(1);
  expect([findPlace(), server.requests, messages]).toEqual([[], [], []]);
});

test.each(addresses.flatMap((address) => [[address, false], [address, true]]))("with a session %s keeps the room of the menu until it comes (folded: %s)", async (address, collapseNavigation) => {
  isSignedIn = true;
  localStorage.setItem("calderaUserSettings", JSON.stringify({ collapseNavigation }));
  await load(address);
  const isFolded = () => all(".menu-room")[0].classList.contains("is-folded");
  expect([findPlace(), isFolded(), server.requests]).toEqual([["room"], collapseNavigation, []]);
  const release = server.hold();
  await answer();
  expect([findPlace(), isFolded()]).toEqual([["room"], collapseNavigation]);
  expect(server.requests).toContain("GET plugins");
  await release();
  await flushPromises();
  expect([findPlace(), messages]).toEqual([["menu"], []]);
});

test("a session that ends while the page is open says so, and the next page is the login page", async () => {
  isSignedIn = true;
  await load("/operations");
  const release = server.hold();
  await answer();
  isSignedIn = false;
  await release();
  await flushPromises();
  expect(messages.some((text) => text.includes(ENDED))).toBe(true);
  const going = app.router.push("/agents");
  await flushPromises();
  await answer();
  await going;
  expect(app.router.currentRoute.value.path).toBe("/login");
  expect([all("#login").length, findPlace()]).toEqual([1, []]);
});
