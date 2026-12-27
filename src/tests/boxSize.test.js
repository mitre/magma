import { vi } from "vitest";

import { explore, prepare, views } from "./explore";

// A chart works out its size once, when it is made. After that the window is not the only thing that changes its place: the
// menu comes late and can be folded. So what works out its own size follows its own box and not the window. The test finds the
// pages, the charts on them and the pages of the plugins next to magma itself.
const { charts, boxes } = vi.hoisted(() => ({ charts: new Map(), boxes: new Set() }));
vi.mock("bulma-toast", () => ({ toast: () => {} }));
vi.mock("echarts", () => ({ init: (element) => {
  const chart = { showLoading: () => {}, hideLoading: () => {}, setOption: () => {}, resize: vi.fn() };
  charts.set(element, chart);
  return chart;
} }));
beforeAll(prepare);
beforeEach(() => {
  charts.clear();
  boxes.clear();
  vi.spyOn(globalThis, "ResizeObserver").mockImplementation(function Observer(draw) {
    this.draw = draw;
    this.observe = (element) => boxes.add(Object.assign(this, { element }));
    this.disconnect = () => boxes.delete(this);
  });
});
afterEach(() => vi.mocked(globalThis.ResizeObserver).mockRestore());

const found = new Set();
test.each(Object.keys(views))("each chart of %s is drawn again when its box changes", async (file) => {
  const wrong = new Set();
  await explore(views[file], () => charts.forEach((chart, element) => {
    if (!element.isConnected) return;
    found.add(element.id);
    chart.resize.mockClear();
    boxes.forEach((box) => { if (box.element.contains(element)) box.draw(); });
    if (!chart.resize.mock.calls.length) wrong.add(element.id);
  }), undefined, { isOnlyOpened: true });
  expect([...wrong]).toEqual([]);
  // Nothing follows a page that was left
  expect(boxes.size).toBe(0);
}, 60000);

test("the charts were found", () => {
  // As many as today. Lower it only with a reason.
  expect(found.size).toBeGreaterThanOrEqual(4);
});

const sources = {
  ...import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**"], { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob("../../../*/gui/**/*.{vue,js}", { query: "?raw", import: "default", eager: true }),
};
test("nothing follows the size of the window in place of its own box", () => {
  expect(Object.keys(sources).length).toBeGreaterThanOrEqual(115);
  expect(Object.keys(sources).filter((file) => /addEventListener\(\s*["'`]resize|\bonresize\b/.test(sources[file]))).toEqual([]);
});
