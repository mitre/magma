import { vi } from "vitest";

import { explore, prepare, views } from "./explore";

// The other tests of whole pages refuse every change, so that nothing disappears on the way. Here the server makes every
// change, and then a page has to work with what is left. The test finds the pages and their buttons itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

const deleted = new Set();
async function findErrors(view, options) {
  const errors = new Set();
  const onError = (error, part) => errors.add(`${part?.$options.__file?.split("/").at(-1)}: ${error.message}`);
  for (const isFromTheEnd of [false, true]) await explore(view, () => {}, undefined, { isFromTheEnd, onError, ...options });
  return errors;
}

test.each(Object.keys(views))("%s goes on after each change that the server makes", async (file) => {
  // What the test browser cannot do goes wrong with a server that refuses every change, too
  const known = await findErrors(views[file]);
  let gone = [];
  const found = await findErrors(views[file], {
    refuse: (method, url) => {
      if (method !== "DELETE") return;
      gone.push(decodeURIComponent(url.split("/").at(-1)));
      deleted.add(url.split("/")[3]);
    },
    // What was deleted is in no list any more
    answer: (path, data) => (Array.isArray(data) ? data.filter((item) => !gone.some((id) => item === id || Object.values(item).includes(id))) : data),
    // It comes back with the next list, for the buttons that come after "Delete"
    onAction: () => { gone = []; },
  });
  expect([...found].filter((error) => !known.has(error))).toEqual([]);
}, 300000);

test("the pages have deleted something", () => {
  // As many as today. Lower it only with a reason.
  expect(deleted.size).toBeGreaterThanOrEqual(7);
});
