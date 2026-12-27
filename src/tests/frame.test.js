import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";

import { all, makeServer, openApp, pages, prepareApp } from "./wholeApp";

// The menu, the tabs and the page share the window. The test browser places nothing, so this looks at what holds them in place:
// the room of the menu is taken before the menu has come, and the tab of the open page is brought into sight.
vi.mock("axios", () => ({ default: { create: () => ({ head: async () => {}, get: async () => ({ data: [] }) }) } }));
const boxes = new Set();
let server;
let app;
beforeEach(() => {
  prepareApp();
  server = makeServer();
  boxes.clear();
  vi.spyOn(globalThis, "ResizeObserver").mockImplementation(function Observer(draw) {
    this.observe = (element) => boxes.add({ draw, element });
    this.disconnect = () => {};
  });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  app?.close();
  app = null;
  delete Element.prototype.scrollIntoView;
  localStorage.clear();
  vi.mocked(globalThis.ResizeObserver).mockRestore();
  vi.useRealTimers();
});

// As many as today. Lower it only with a reason.
const places = pages.filter((path) => path !== "/");
test("the pages were found", () => expect(places.length).toBeGreaterThanOrEqual(13));

describe.each(places)("the frame of %s", (path) => {
  test.each([true, false])("keeps the room of the menu until it comes (folded: %s)", async (collapseNavigation) => {
    localStorage.setItem("calderaUserSettings", JSON.stringify({ collapseNavigation }));
    const release = server.hold();
    app = await openApp(server, path);
    const [room] = all(".menu-room");
    expect(all("#navigation")).toEqual([]);
    expect(room.nextElementSibling.localName).toBe("main");
    expect(room.classList.contains("is-folded")).toBe(collapseNavigation);
    await release();
    await flushPromises();
    expect(all(".menu-room")).toEqual([]);
    expect(all("#navigation").length).toBe(1);
  });

  test("shows its tab, also when the bar gets another size", async () => {
    app = await openApp(server, "/");
    await app.go(path);
    const [tab] = all("#tabs .is-primary");
    expect(Element.prototype.scrollIntoView.mock.contexts).toEqual([tab.parentElement]);
    Element.prototype.scrollIntoView.mockClear();
    const bars = [...boxes].filter(({ element }) => element.id === "tabs");
    expect(bars.length).toBe(1);
    bars[0].draw();
    expect(Element.prototype.scrollIntoView.mock.contexts).toEqual([tab.parentElement]);
  });
});
