import { vi } from "vitest";

import { all, choose, chosen, findButton, makeServer, openApp, pages, pass, prepareApp, press, write } from "./wholeApp";

// Somebody goes to another page and comes back. The search is as it was, and the page that was left asks the server for
// nothing more. The test finds the pages and their searches itself.
vi.mock("axios", () => ({ default: { create: () => ({ head: async () => {} }) } }));

let app;
beforeAll(prepareApp);
afterEach(() => app.close());

const other = (page) => (page === "/planners" ? "/contacts" : "/planners");
const FIELDS = "#router input:not([type=radio], [type=checkbox], [type=file]), #router select";
const findFields = () => all(FIELDS).filter((field) => !field.closest(".modal"));
const read = (field) => (field.matches("select") ? chosen(field) : field.value);
const countShown = () => all("#router *").filter((element) => !element.closest(".modal, option, select")).length;

// A search is a field that sends nothing and hides a part of the page. Returns what is in it, or nothing if it is no search.
async function tryField(server, index) {
  const field = findFields()[index];
  const [before, value, sent] = [countShown(), read(field), server.requests.length];
  if (field.matches("select")) {
    const option = [...field.options].findLast((item) => !item.disabled);
    if (!option) return undefined;
    await choose(field, option.text);
  } else await write(field, "second");
  const isSearch = countShown() < before && server.requests.length === sent && read(field) !== value;
  return isSearch ? read(field) : undefined;
}

const searches = [];
test.each(pages)("a search on %s is still there after a visit to another page", async (page) => {
  const server = makeServer();
  app = await openApp(server, page);
  const count = findFields().length;
  const lost = [];
  for (let index = 0; index < count; index += 1) {
    app.close();
    app = await openApp(server, page);
    const value = await tryField(server, index);
    if (value === undefined) continue;
    const name = `${page} ${index}`;
    searches.push(name);
    const shown = countShown();
    await app.go(other(page));
    await app.go(page);
    if (read(findFields()[index]) !== value || countShown() !== shown) lost.push(name);
  }
  expect(lost).toEqual([]);
});

test("the searches were found", () => {
  expect(pages.length).toBeGreaterThanOrEqual(14);
  // The five of the abilities and the one of the profiles. Lower it only with a reason.
  expect(searches.length).toBeGreaterThanOrEqual(6);
});

test("the search for abilities is empty again after 'Clear Filters' and a visit to another page", async () => {
  app = await openApp(makeServer(), "/abilities");
  const box = () => document.querySelector('input[placeholder="Find an ability..."]');
  await write(box(), "second");
  await press(findButton("Clear Filters"));
  await app.go("/planners");
  await app.go("/abilities");
  expect([box().value, all(".ability").length]).toEqual(["", 2]);
});

test("a link to the abilities of a plugin counts more than the search before", async () => {
  app = await openApp(makeServer(), "/abilities");
  const plugins = () => all("#router form select").find((list) => list.closest(".field").textContent.includes("Plugin"));
  await choose(plugins(), "second");
  await write(document.querySelector('input[placeholder="Find an ability..."]'), "second");
  await app.go("/planners");
  await app.go("/abilities?plugin=first-plugin");
  expect(chosen(plugins())).toBe("first-plugin");
  expect(all(".ability").map((box) => box.querySelector("strong").textContent)).toEqual(["first-ability"]);
});

test("a search among the abilities of a plugin is still there after a visit to another page", async () => {
  app = await openApp(makeServer(), "/abilities?plugin=first-plugin");
  const box = () => document.querySelector('input[placeholder="Find an ability..."]');
  await write(box(), "nothing like this");
  await app.go("/planners");
  await app.go("/abilities?plugin=first-plugin");
  expect([box().value, all(".ability").length]).toEqual(["nothing like this", 0]);
  // The address of another plugin begins anew
  await app.go("/planners");
  await app.go("/abilities?plugin=second-plugin");
  expect([box().value, all(".ability").map((item) => item.querySelector("strong").textContent)]).toEqual(["", ["second-ability"]]);
});

// What a page asks for in half a minute by itself
async function findRepeated(server) {
  server.requests.length = 0;
  await pass(30);
  return server.requests.reduce((counts, request) => ({ ...counts, [request]: (counts[request] ?? 0) + 1 }), {});
}
// A page can ask more often once something is chosen, for example an operation
async function openChosen(server, page) {
  app = await openApp(server, page);
  for (const list of all("#router select").filter((item) => !item.closest(".modal"))) {
    const option = [...list.options].find((item) => !item.disabled && item.text.includes("first"));
    if (option) await choose(list, option.text);
  }
}

const repeating = [];
test.each(pages)("%s asks for nothing more after it was left", async (page) => {
  const server = makeServer();
  await openChosen(server, page);
  if (Object.keys(await findRepeated(server)).length) repeating.push(page);
  await app.go(other(page));
  expect(await findRepeated(server)).toEqual({});
});

test.each(pages)("%s asks for nothing more when it was left before it was loaded", async (page) => {
  const server = makeServer();
  await openChosen(server, page);
  for (let time = 0; time < 3; time += 1) {
    await app.go(other(page));
    const release = server.hold();
    await app.go(page);
    await app.go(other(page));
    await release();
  }
  expect(await findRepeated(server)).toEqual({});
});

test.each(pages)("%s asks as often as at first after some visits to another page", async (page) => {
  const server = makeServer();
  await openChosen(server, page);
  const first = await findRepeated(server);
  for (let time = 0; time < 3; time += 1) {
    await app.go(other(page));
    await app.go(page);
  }
  expect(await findRepeated(server)).toEqual(first);
});

test("the page of the operations asks for nothing more when it was left before a new operation was started", async () => {
  const server = makeServer();
  app = await openApp(server, "/operations");
  await press(findButton("New Operation"));
  const area = document.querySelector(".modal.is-active");
  await write(area.querySelector('input[placeholder="Operation Name"]'), "My name");
  const release = server.hold();
  await press(findButton("Start", area));
  expect(server.requests).toContain("POST operations");
  await app.go("/planners");
  await release();
  expect(await findRepeated(server)).toEqual({});
});

test("the pages that ask again by themselves were found", () => {
  expect(repeating).toEqual(expect.arrayContaining(["/agents", "/operations"]));
});
