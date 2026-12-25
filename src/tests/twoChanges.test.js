import { addSecond, explore, isObject, prepare, views } from "./explore";

// Two changes of one object, one right after the other: the second one must not take back the first one. A page does that when
// it sends more than what was changed, with values that it has read before the first change.
// The test finds the pages, their buttons, their lists and the requests itself. The server takes every field of a change, and
// after the first one the page gets no list any more. It gets the answers to its changes, or in the second round not even those.
beforeAll(prepare);

const isEqual = (one, other) => JSON.stringify(one) === JSON.stringify(other);
const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const twice = new Set();
test.each(Object.keys(views))("%s does not take back a change that it has just made", async (file) => {
  const wrong = new Set();
  for (const isAnswered of [true, false]) {
    for (const isFromTheEnd of [false, true]) {
      // By address: each object as the page has read it, and as the server has it after a change
      const read = new Map();
      const changed = new Map();
      const answer = (path, data, url) => {
        const all = addSecond(path, data);
        if (isObject(all)) read.set(url, all);
        else all.filter(isObject).forEach((item) => Object.values(item).filter((value) => typeof value === "string").forEach((id) => read.set(`${url}/${id}`, item)));
        return all;
      };
      const refuse = (method, url, body) => {
        if (method === "GET") return changed.size ? new Promise(() => {}) : undefined;
        if (!["PATCH", "PUT"].includes(method) || !read.has(url)) return new Error("refused");
        const before = read.get(url);
        const now = changed.get(url) ?? before;
        const others = Object.keys(body).filter((name) => !isEqual(body[name], now[name]));
        // The last row of a list can be deleted again, together with other changes of the same form
        const takenBack = others.filter((name) => changed.has(url) && isEqual(body[name], before[name]) && !isEqual(body[name], []));
        // Somebody can choose the first value again, but then nothing else changes
        if (takenBack.length && others.length > 1) wrong.add(`${method} ${url} takes back ${takenBack}`);
        if (changed.has(url)) twice.add(`${nameOf(file)} ${method} ${url.split("/").at(-2)}`);
        changed.set(url, structuredClone({ ...now, ...JSON.parse(JSON.stringify(body)) }));
        return isAnswered ? { status: 200, data: structuredClone(changed.get(url)) } : new Promise(() => {});
      };
      await explore(views[file], () => {}, undefined, { answer, refuse, isFilledIn: true, isFromTheEnd });
    }
  }
  expect([...wrong]).toEqual([]);
}, 300000);

test("objects that were changed twice were found", () => {
  // As many as today. Lower it only with a reason.
  expect(twice.size).toBeGreaterThanOrEqual(6);
  expect([...twice]).toContain("OperationsView PATCH operations");
});
