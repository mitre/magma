import { flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { vi } from "vitest";

import router from "../router.js";

// Who signs in must see nothing that the last user has seen. The server takes care of what it sends, but the page keeps
// what it has got already. The test finds the stores and their fields itself and fills every field for one user. Then the
// next one signs in on the same page. It also finds every page that can be asked for before signing in, and that "Back" can show.

const server = vi.hoisted(() => ({
  user: null,
  head: async () => { if (!server.user) throw Object.assign(new Error("401"), { response: { status: 401 } }); },
}));
// router.js asks this one who is signed in
vi.mock("axios", () => ({ default: { create: () => ({ head: server.head }) } }));

const $api = {
  head: server.head,
  get: async () => ({ data: { access: server.user, version: "1" } }),
  // Answers a wrong password like a right one
  post: async (url, form) => { server.user = url === "/enter" && form.get("password") === "right" ? form.get("username") : null; },
};
const mark = "only for the first user";
const files = import.meta.glob("../stores/*.js");
// An address for each page, with any word for a part that can differ
const pages = router.getRoutes().filter(({ name }) => name !== "login").map(({ path }) => `${path.replace(/:\w+(\(.*?\))?[*+?]?/g, "word")}?a=1#b`);

// A page that the browser loads anew runs every module again
async function loadPage() {
  vi.resetModules();
  const listen = vi.spyOn(window, "addEventListener").mockClear();
  setActivePinia(createPinia());
  const modules = await Promise.all(Object.values(files).map((load) => load()));
  const stores = modules.flatMap((module) => Object.values(module)).map((useStore) => useStore());
  const { default: router } = await import("../router.js");
  const { pathname, search, hash } = window.location;
  await router.push(pathname + search + hash);
  // What this page does when the browser shows it
  const listeners = listen.mock.calls.filter(([name]) => name === "pageshow").map(([, listener]) => listener);
  const show = (persisted) => listeners.forEach((listener) => listener({ persisted }));
  return { stores, router, show, auth: stores.find(({ $id }) => $id === "auth") };
}

let page;
let isLeft;
const fill = () => page.stores.forEach((store) => Object.keys(store.$state).forEach((name) => { store.$state[name] = mark; }));
beforeEach(async () => {
  const leave = (change) => (url) => {
    isLeft = true;
    window.history[change]({}, "", url);
  };
  const { location } = window;
  const actions = { assign: leave("pushState"), replace: leave("replaceState"), reload: () => leave("replaceState")(location.href) };
  vi.stubGlobal("location", new Proxy({}, { get: (_, name) => actions[name] ?? location[name] }));
  vi.stubGlobal("scrollTo", () => {});
  vi.spyOn(console, "log").mockImplementation(() => {});

  server.user = "RED";
  window.history.replaceState({}, "", "/operations");
  page = await loadPage();
  fill();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  isLeft = false;
});

// What the browser does after an action
async function act(action) {
  await action();
  await flushPromises();
  if (isLeft) page = await loadPage();
  isLeft = false;
}
const findLeft = () => page.stores.filter(({ $state }) => JSON.stringify($state).includes(mark)).map(({ $id }) => $id);
const signIn = (name, password = "right") => act(() => page.auth.login({ value: name }, { value: password }, $api));

test("the stores are found and filled", () => {
  // As many as today. Lower it only with a reason.
  expect(findLeft().length).toBeGreaterThanOrEqual(11);
  expect(findLeft().length).toBe(page.stores.length);
  expect(page.stores.flatMap(({ $state }) => Object.keys($state)).length).toBeGreaterThanOrEqual(42);
});

test("the pages are found", () => {
  // As many as today. Lower it only with a reason.
  expect(pages.length).toBeGreaterThanOrEqual(16);
  expect(pages.filter((address) => address.includes("word")).length).toBeGreaterThanOrEqual(2);
});

test("signing out empties every store and opens the login page", async () => {
  await act(() => page.auth.logout($api));
  expect(findLeft()).toEqual([]);
  expect(page.router.currentRoute.value.name).toBe("login");
});

test("nothing changes when signing out has failed", async () => {
  await act(() => expect(page.auth.logout({ post: async () => { throw new Error("no answer"); } })).rejects.toThrow("no answer"));
  expect(findLeft().length).toBe(page.stores.length);
  expect(page.router.currentRoute.value.name).toBe("operations");
});

async function expectNothingLeft(address) {
  expect(page.router.currentRoute.value.name).toBe("login");
  // After a wrong password the login page stays and still knows which page was asked for
  await expect(signIn("BLUE", "wrong")).rejects.toMatch("Incorrect");
  expect(page.router.currentRoute.value.name).toBe("login");
  await signIn("BLUE");
  expect(server.user).toBe("BLUE");
  expect(findLeft()).toEqual([]);
  expect(page.router.currentRoute.value.fullPath).toBe(address);
}

test("the next user finds nothing of a user who has signed out", async () => {
  await act(() => page.auth.logout($api));
  await expectNothingLeft("/");
});

// The next click leads to the login page, and from there to the page that was asked for
test.each([
  ...pages,
  // A page of this server too
  "//some.name/page",
])("the next user finds nothing of a user whose session has ended before %s", async (address) => {
  // From another page, because opening the same one does nothing
  await page.router.push(pages.find((other) => other !== address));
  server.user = null;
  await page.router.push(address);
  await expectNothingLeft(address);
});

// The browser can keep a page as it was when another one is loaded
test.each(pages)("the next user finds nothing on %s when the browser shows it again", async (address) => {
  window.history.replaceState({}, "", address);
  page = await loadPage();
  fill();
  document.body.textContent = mark;
  const kept = page;

  window.history.pushState({}, "", "/login");
  page = await loadPage();
  await act(() => page.auth.logout($api));
  await signIn("BLUE");

  page = kept;
  window.history.pushState({}, "", address);
  await act(() => page.show(true));
  expect(findLeft()).toEqual([]);
  // Also while the server has not answered yet
  expect(document.body.textContent).toBe("");
  expect(page.router.currentRoute.value.fullPath).toBe(address);
});

test("a page that has just been loaded is not loaded again", async () => {
  await act(() => page.show(false));
  expect(findLeft().length).toBe(page.stores.length);
});

test.each(["/login", "/login/", "/LOGIN"])("signing in at %s opens the first page", async (address) => {
  server.user = null;
  window.history.replaceState({}, "", address);
  page = await loadPage();
  await expectNothingLeft("/");
});
