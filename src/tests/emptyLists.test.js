import { explore, prepare, views } from "./explore";

// The server can have none of anything: no agent, no ability, an ability without a command. A page that works with a
// full list also has to work with an empty one. The test opens each view with a full server and notes the lists that the
// view gets, also those inside of an object. Then it opens the view once for each of them, with this list empty.
beforeAll(prepare);

// The names of the lists in an answer: "agents" for /agents, and "host_group" for the list with this name in an operation
function findLists(data, name) {
  if (!data || typeof data !== "object") return [];
  if (Array.isArray(data)) return [name, ...data.flatMap((item) => findLists(item))].filter(Boolean);
  return Object.entries(data).flatMap(([key, item]) => findLists(item, key));
}

function empty(data, list, name) {
  if (!data || typeof data !== "object") return data;
  if (Array.isArray(data)) return name === list ? [] : data.map((item) => empty(item, list));
  return Object.fromEntries(Object.entries(data).map(([key, item]) => [key, empty(item, list, key)]));
}
const nameOf = (path) => path.match(/(\w+)\$$/)?.[1];

// What goes wrong in a view, by the file and the words of the error
async function findErrors(view, answer, more = {}) {
  const errors = new Set();
  const onError = (error, part) => errors.add(`${part?.$options.__file?.split("/").at(-1)}: ${error.message}`);
  await explore(view, () => {}, undefined, { answer, onError, ...more });
  return errors;
}

// What goes wrong with full lists. This server refuses every change, so it also shows which page fails after a refusal.
const expected = {
  // The test browser has no clipboard and cannot draw the graph
  "OperationsView.vue": [
    "CommandPopup.vue: Cannot read properties of undefined (reading 'writeText')",
    "Graph.vue: graph.value.exportAsSvgText is not a function",
    "Graph.vue: graph.value.translateFromSvgToDomCoordinates is not a function",
  ],
};

// Another person or the server itself can also remove something while a page is open: the agents of an operation leave
// while somebody types a command for one of them. Only a page that reads its data again by itself notices that.
const isList = (path) => Boolean(nameOf(path));
const emptyInside = (data) => {
  if (!data || typeof data !== "object") return data;
  if (Array.isArray(data)) return data.map((item) => (item && typeof item === "object" ? emptyAll(item) : item));
  return emptyAll(data);
};
const emptyAll = (data) => Object.fromEntries(Object.entries(data).map(([key, item]) => [key, Array.isArray(item) ? [] : emptyInside(item)]));

// An ability can have code instead of a command: a plugin of the server makes the command from it
let withoutCommand = 0;
const withCode = (data) => {
  if (!data || typeof data !== "object") return data;
  if (Array.isArray(data)) return data.map(withCode);
  const isExecutor = "command" in data && "platform" in data;
  withoutCommand += isExecutor;
  return isExecutor ? { ...data, command: null, code: "package main", language: "go", build_target: "built.exe" }
    : Object.fromEntries(Object.entries(data).map(([key, item]) => [key, withCode(item)]));
};
test.each(Object.keys(views))("%s works with an ability that has code instead of a command", async (name) => {
  const known = await findErrors(views[name], (path, data) => data);
  const found = await findErrors(views[name], (path, data) => withCode(data));
  expect([...found].filter((error) => !known.has(error))).toEqual([]);
}, 300000);

let readAgain = 0;
test.each(Object.keys(views))("%s works when a list gets empty while it is open", async (name) => {
  const known = await findErrors(views[name], (path, data) => data);
  const errors = [];
  for (const [what, later] of [["the lists", (path, data) => (Array.isArray(data) && isList(path) ? [] : data)], ["what they hold", (path, data) => emptyInside(data)]]) {
    const found = await findErrors(views[name], (path, data) => data, { later, onReadAgain: () => { readAgain += 1; } });
    found.forEach((error) => known.has(error) || errors.push(`without ${what} | ${error}`));
  }
  expect(errors).toEqual([]);
}, 300000);

let count = 0;
test.each(Object.keys(views))("%s works after a refused change and with an empty list", async (name) => {
  const lists = new Set();
  const known = await findErrors(views[name], (path, data) => {
    findLists(data, nameOf(path)).forEach((list) => lists.add(list));
    return data;
  });
  count += lists.size;
  expect([...known].sort()).toEqual(expected[name.split("/").at(-1)] ?? []);
  const errors = [];
  for (const list of lists) {
    const found = await findErrors(views[name], (path, data) => empty(data, list, nameOf(path)));
    found.forEach((error) => known.has(error) || errors.push(`without ${list} | ${error}`));
  }
  expect(errors).toEqual([]);
}, 300000);

test("the lists were found", () => {
  // 213 today, all views together. Lower it only with a reason.
  expect(count).toBeGreaterThanOrEqual(200);
  // 76 today
  expect(withoutCommand).toBeGreaterThanOrEqual(70);
  // 12 today
  expect(readAgain).toBeGreaterThanOrEqual(10);
});
