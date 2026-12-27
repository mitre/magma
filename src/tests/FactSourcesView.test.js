import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { axe, toHaveNoViolations } from "jest-axe";
import { vi } from "vitest";
import { useSourceStore } from "../stores/sourceStore";
import FactSourcesView from "../views/FactSourcesView.vue";

expect.extend(toHaveNoViolations);
const wrapper = mount(FactSourcesView);
// Known faults of the page: the source list has no label.
// Change test.fails to test when they are fixed.
test.fails("FactSourcesView should have no accessibility violations", async () => {
  const results = await axe(wrapper.element, {
    // Set axe rules: https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md
    rules: {
      region: { enabled: false },
    },
  });
  expect(results).toHaveNoViolations();
});

async function openPage(refuses, more = {}) {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const chosen = { id: "s-1", name: "Chosen", facts: [], rules: [], relationships: [], ...more };
  const sent = { post: [], put: [], delete: [] };
  const change = (method) => async (url, body) => {
    if (refuses) throw new Error("refused");
    sent[method].push(JSON.parse(JSON.stringify(body ?? null)));
    return { data: { ...body, id: "s-2" } };
  };
  const $api = { get: async (url) => ({ data: url.endsWith("/sources") ? [chosen] : [] }), ...Object.fromEntries(Object.keys(sent).map((method) => [method, change(method)])) };
  const plugins = [createTestingPinia({ createSpy: vi.fn, stubActions: false })];
  const page = mount(FactSourcesView, { global: { plugins, provide: { $api } } });
  const store = useSourceStore();
  await flushPromises();
  store.selectSource(chosen);
  await flushPromises();
  const press = async (label) => {
    await page.findAll("button").find((button) => button.text() === label).trigger("click");
    await flushPromises();
  };
  return { page, store, chosen, press, sent };
}

test.each(["New Source", "Delete Source"])("the chosen source stays, with what is typed in it, when the server refuses: %s", async (label) => {
  const { page, store, chosen, press } = await openPage(true);
  store.selectedSource.name = "Typed";
  await press(label);
  expect(store.selectedSource).toEqual({ ...chosen, name: "Typed" });
  expect(store.hasUnsavedChanges).toBe(true);
  expect(page.text()).toContain("Download Report");
});

// The page shows neither the adjustments nor a field that a later server adds. The server replaces the whole source with what it gets
test.each([["Save", "put", { name: "Typed" }], ["Duplicate Source", "post", { name: "Chosen (copy)", id: "" }]])("%s sends back what the page does not show", async (label, method, changed) => {
  const hidden = { adjustments: [{ ability_id: "a-1", trait: "host.user.name", value: "admin", offset: 3 }], later: { any: [1] } };
  const { page, chosen, press, sent } = await openPage(false, hidden);
  await page.find(".content h3 + button").trigger("click");
  await page.find(".content input[type=text]").setValue("Typed");
  await press(label);
  expect(sent[method]).toEqual([{ ...chosen, ...changed }]);
});

test("no source is chosen after the chosen one is deleted", async () => {
  const { page, store, press } = await openPage(false);
  await press("Delete Source");
  expect(store.selectedSource).toEqual({});
  expect(page.text()).not.toContain("Download Report");
});

// What somebody else saves meanwhile, the list gets when the person comes back to the page. When nothing on the page is unsaved
// any more, it has to be there too: the next save sends the whole source and would take it away on the server.
describe("what somebody else has saved", () => {
  const copy = (value) => JSON.parse(JSON.stringify(value));
  // With the texts in the order of the fields on the page
  const own = {
    facts: { trait: "own", value: "own value", score: 1, created: "" },
    rules: { trait: "own", action: "ALLOW", match: "own match" },
    relationships: { source: { trait: "own", created: "" }, edge: "own edge", target: { trait: "own target", created: "" } },
  };
  // With every save the server gives a new time to each fact, also to those that are the same as before
  let saves = 0;
  const setTimes = (value, time) => JSON.parse(JSON.stringify(value).replace(/"created":"[^"]*"/g, `"created":"${time}"`));
  const readServer = () => setTimes(server, "");
  const other = JSON.parse(JSON.stringify(own).replaceAll("own", "other"));
  const lists = Object.keys(own);
  // One for each field in it, with only this field changed. The time is not one that somebody changes
  const changeEach = (entry) => Object.entries(entry).filter(([field]) => field !== "created").flatMap(([field, value]) => (
    typeof value === "object" ? changeEach(value) : [typeof value === "number" ? value + 1 : `other ${value}`]
  ).map((changed) => ({ ...entry, [field]: changed })));
  const tables = Object.keys(import.meta.glob("../components/sources/*.vue"));

  let server, page, store, answers, isRefused, $api;
  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server = { id: "s-1", name: "Mine", adjustments: [], ...Object.fromEntries(lists.map((list) => [list, [copy(own[list])]])) };
    answers = [];
    isRefused = false;
    const put = (url, body) => new Promise((resolve, reject) => {
      if (isRefused) {
        answers.push(() => reject(new Error("refused")));
        return;
      }
      server = setTimes(body, (saves += 1));
      const data = copy(server);
      answers.push(() => resolve({ data }));
    });
    $api = { get: async (url) => ({ data: url.endsWith("/sources") ? [copy(server)] : [] }), put };
    page = mount(FactSourcesView, { attachTo: document.body, global: { plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })], provide: { $api } } });
    await flushPromises();
    store = useSourceStore();
    store.selectSource(store.sources[0]);
    await flushPromises();
  });
  afterEach(() => page.unmount());

  const write = (value) => (store.selectedSource.facts[0].value = value);
  const save = (refuses = false) => {
    isRefused = refuses;
    store.saveSource($api).catch(() => {});
  };
  const answer = async () => {
    answers.shift()();
    await flushPromises();
  };
  // Somebody else has saved, and this person comes back to the page
  const readList = async () => {
    server = setTimes(server, (saves += 1));
    window.dispatchEvent(new Event("focus"));
    await flushPromises();
  };
  // The other person adds something to each list, at the end or at the start
  const addOther = (at = 1) => {
    lists.forEach((list) => server[list].splice(at, 0, copy(other[list])));
    return readList();
  };

  test.each([
    ["was read between two saves, the second one refused", async () => {
      write("mine");
      save();
      save(true);
      await answer();
      await addOther();
      await answer();
    }],
    ["was read while a text was typed that is taken back", async () => {
      write("mine");
      await addOther();
      write(own.facts.value);
    }],
  ])("it %s", async (way, go) => {
    await go();
    await flushPromises();
    expect(store.hasUnsavedChanges).toBe(false);
    expect(page.text()).toContain("other value");
    save();
    await answer();
    expect(server.facts.map(({ trait }) => trait)).toEqual(["own", "other"]);
  });

  const nameIt = async (meanwhile) => {
    await page.find("h3 + button").trigger("click");
    await meanwhile();
    await page.find("input").setValue("Typed");
    await page.findAll("button").find((button) => button.text() === "Save").trigger("click");
    await answer();
  };
  test("it was read while the name was in the form", async () => {
    await nameIt(addOther);
    expect(readServer()).toMatchObject({ name: "Typed", facts: [own.facts, other.facts] });
  });
  test("a source that somebody else has deleted is made again when a name is typed", async () => {
    await nameIt(() => {
      server.id = "s-2";
      return readList();
    });
    expect(readServer()).toMatchObject({ id: "s-1", name: "Typed", facts: [own.facts] });
  });

  test("a source that somebody else has deleted goes when the form for its name is closed without a save", async () => {
    await page.find("h3 + button").trigger("click");
    server.id = "s-2";
    await readList();
    expect(store.selectedSource.id).toBe("s-1");
    await page.findAll("button").find((button) => button.text() === "Cancel").trigger("click");
    expect(store.selectedSource).toEqual({});
  });

  test("the tables were found", () => {
    expect(page.findAll("table")).toHaveLength(tables.length);
    expect(tables).toHaveLength(lists.length);
  });

  // The first button of a row opens it, and saves it when it is open
  describe.each(lists.map((list, table) => [list, table]))("while a row is open in the table of the %s:", (list, table) => {
    const findRows = () => page.findAll("table")[table].findAll("tbody tr");
    const press = (row) => row.find("button").trigger("click");
    const findTexts = (row) => row.findAll("input").filter(({ element }) => element.value.startsWith("own"));
    const findOpen = () => findRows().filter((row) => findTexts(row).length);

    test("the row stays under the fingers when what is typed is taken back", async () => {
      await press(findRows()[0]);
      const fields = findTexts(findRows()[0]);
      expect(fields.length).toBeGreaterThan(1);
      for (const field of fields) {
        const text = field.element.value;
        await field.setValue("mine");
        await addOther();
        await field.setValue(text);
        await flushPromises();
        expect(store.hasUnsavedChanges).toBe(false);
        expect(findRows()).toHaveLength(server[list].length);
        expect(field.element.isConnected).toBe(true);
      }
    });

    test.each([["behind", 1], ["before", 0]])("what comes %s it is still there after the row is written and saved", async (place, at) => {
      await press(findRows()[0]);
      await addOther(at);
      expect(findRows()).toHaveLength(2);
      const [row] = findOpen();
      await findTexts(row)[0].setValue("mine");
      await press(row);
      await answer();
      const mine = JSON.parse(JSON.stringify(own[list]).replace(/"own[^"]*"/, '"mine"'));
      expect(readServer()).toMatchObject({ ...Object.fromEntries(lists.map((name) => [name, expect.arrayContaining([other[name]])])), [list]: at ? [mine, other[list]] : [other[list], mine] });
      expect(findOpen()).toEqual([]);
    });

    test("it stays the same one of two equal rows", async () => {
      const readOpen = () => findRows().map((row) => row.findAll("input").length > 0);
      server[list].push(copy(own[list]));
      await readList();
      await press(findRows()[1]);
      await addOther(2);
      expect(readOpen()).toEqual([false, true, false]);
      const add = `add ${list.slice(0, -1)}`;
      for (const count of [4, 5]) {
        await page.findAll("button").find((button) => button.text().toLowerCase() === add).trigger("click");
        await flushPromises();
        expect(readOpen()).toEqual([...Array(count - 1).fill(false), true]);
      }
    });

    test.each([1, 0])("the row stays when an earlier save of it is refused, with something else at %i", async (at) => {
      await press(findRows()[0]);
      const text = findTexts(findRows()[0])[0].element.value;
      await findTexts(findRows()[0])[0].setValue("own, too");
      isRefused = true;
      await press(findRows()[0]);
      await addOther(at);
      await press(findRows()[0]);
      const [field] = findTexts(findRows()[0]);
      await field.setValue(text);
      await answer();
      expect(store.hasUnsavedChanges).toBe(false);
      expect(findRows()).toHaveLength(2);
      const [row] = findOpen();
      expect(row.element).toBe(findRows()[1 - at].element);
      expect(findTexts(row)[0].element.value).toBe(text);
    });

    test("it goes with the source that somebody else has deleted", async () => {
      await press(findRows()[0]);
      server.id = "s-2";
      await readList();
      expect(store.selectedSource).toEqual({});
      expect(page.findAll("table")).toEqual([]);
      store.selectSource(store.sources[0]);
      await flushPromises();
      expect(findOpen()).toEqual([]);
    });

    // The form for the name of the source is open all the time, too
    test.each([
      ["written and saved", async (row) => {
        await findTexts(row)[0].setValue("mine");
        await press(row);
      }],
      ["saved as it is", press],
      ["deleted", (row) => row.findAll("button").at(-1).trigger("click")],
    ])("what somebody else has saved is still there after the row is %s next to the form for the name", async (what, go) => {
      await page.find("h3 + button").trigger("click");
      await page.find("input").setValue("Typed");
      await press(findRows()[0]);
      await addOther();
      await go(findOpen()[0]);
      await answer();
      const now = readServer();
      lists.forEach((name) => expect(now[name]).toContainEqual(expect.objectContaining(other[name])));
      expect(now[list]).toHaveLength(what === "deleted" ? 1 : 2);
      expect(page.find("input").element.value).toBe("Typed");
      await page.findAll("button").find((button) => button.text() === "Save").trigger("click");
      await answer();
      expect(readServer()).toEqual({ ...now, name: "Typed" });
    });

    test("it closes when somebody else has changed just this one, whatever it is that changed", async () => {
      const changes = changeEach(own[list]);
      expect(changes.length).toBeGreaterThan(2);
      for (const changed of changes) {
        server[list] = [copy(own[list])];
        await readList();
        await press(findRows()[0]);
        expect(findOpen()).toHaveLength(1);
        server[list] = [changed];
        await readList();
        expect(page.findAll("table")[table].findAll("input"), JSON.stringify(changed)).toEqual([]);
        expect(setTimes(store.selectedSource[list], "")).toEqual([changed]);
      }
    });

    test("it closes when another source is opened", async () => {
      await press(findRows()[0]);
      expect(page.findAll("table")[table].findAll("input").length).toBeGreaterThan(1);
      store.selectSource({ ...copy(server), id: "s-2" });
      await flushPromises();
      expect(page.findAll("table")[table].findAll("input")).toEqual([]);
    });
  });
});

// The file holds the fact source and nothing of the answer around it
test("a fact source is saved as a file of its own", async () => {
  const source = { id: "s-1", name: "Facts", facts: [{ trait: "a", value: "b" }], rules: [], relationships: [] };
  const $api = { get: vi.fn(async (url) => ({ data: url.endsWith("sources") ? [source] : source, status: 200, headers: {}, config: {} })) };
  const files = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function save() { files.push([this.download, JSON.parse(decodeURIComponent(this.href.split(",")[1]))]); });
  const page = mount(FactSourcesView, { global: { plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })], provide: { $api } } });
  await flushPromises();
  await page.find("select").setValue(source.id);
  await page.findAll("button").find((button) => button.text() === "Download Report").trigger("click");
  await flushPromises();
  expect(files).toEqual([["Facts.json", source]]);
  click.mockRestore();
  page.unmount();
});
