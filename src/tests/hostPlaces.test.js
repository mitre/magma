import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { vi } from "vitest";

import Graph from "@/components/operations/Graph.vue";
import { useOperationStore } from "@/stores/operationStore";
import config from "@/utils/graphConfig";
import { fillBox, findBox, findLabelMargin, findRing, findSize, findZoom, placeHosts, placeNote, ringsOf, shortenName } from "@/utils/hostPlaces";

// In the graph of an operation nothing lies on anything else: no circle, no ring of an agent and no name of a host. The test
// makes hosts with short and long names and with few and many agents, and works out what each of them covers. The test
// browser cannot measure a letter, so it takes the widest that names have.
const { normal: circle, label } = config.node;
const WIDEST_LETTER = 0.6 * label.fontSize;

const NAMES = ["pc", "win-dc-01", "mail01.lab.example", "a-very-long-machine-name-without-any-space.corp.internal.example.org", "UBUNTU-WEB-02", "Übung für Zoë"];
const makeHosts = (count, first = 0, most = 7) => Object.fromEntries(Array.from({ length: count }, (_, index) => {
  const number = first + index;
  const name = `${number}-${NAMES[number % NAMES.length]}`;
  return [name, { name, agents: Array.from({ length: (number * 3) % (most + 1) }, () => ({ trusted: true })) }];
}));

// The boxes of the circle with its rings and of the name below it
function findBoxes(host, { x, y }) {
  const reach = host.agents.length ? findRing(ringsOf(host.agents).length - 1) : circle.radius;
  const half = (shortenName(host.name).length * WIDEST_LETTER) / 2 + label.background.padding.horizontal;
  const top = y + circle.radius + findLabelMargin(host) - label.background.padding.vertical;
  return [
    { left: x - reach, right: x + reach, top: y - reach, bottom: y + reach },
    { left: x - half, right: x + half, top, bottom: top + label.fontSize + 2 * label.background.padding.vertical },
  ];
}
const lieOnEachOther = (one, other) => one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;
const findAllBoxes = (hosts, places) => Object.entries(hosts).flatMap(([name, host]) => (
  findBoxes(host, places[name]).map((box, index) => ({ ...box, name: `${name} ${index ? "name" : "circle"}` }))
));
function findFaults(hosts, places) {
  const boxes = findAllBoxes(hosts, places);
  return boxes.flatMap((one, index) => boxes.slice(index + 1).filter((other) => lieOnEachOther(one, other)).map((other) => `${one.name} on ${other.name}`));
}

const ROOMS = [300, 640, 900, 1400, undefined];
const COUNTS = [1, 2, 3, 7, 24, 60];
test.each(ROOMS)("no host lies on another one in a graph of %s", (room) => {
  COUNTS.forEach((count) => {
    const hosts = makeHosts(count);
    const places = placeHosts(hosts, {}, room);
    expect(Object.keys(places)).toEqual(Object.keys(hosts));
    expect(findFaults(hosts, places)).toEqual([]);
    // In the middle, and in rows that fit
    const boxes = findAllBoxes(hosts, places);
    const [left, right] = [Math.min(...boxes.map((box) => box.left)), Math.max(...boxes.map((box) => box.right))];
    if (room) expect(right - left).toBeLessThanOrEqual(room);
    expect(Math.abs(left + right)).toBeLessThan(20);
    const { width, height } = findSize(hosts, places);
    expect(width).toBeGreaterThanOrEqual(right - left);
    expect(height).toBeGreaterThanOrEqual(Math.max(...boxes.map(({ bottom }) => bottom)) - Math.min(...boxes.map(({ top }) => top)));
  });
});

test("a host keeps its place when others come, also after somebody has moved it", () => {
  const first = makeHosts(4);
  const places = placeHosts(first, {}, 900);
  const [moved] = Object.keys(first);
  places[moved] = { x: places[moved].x + 90, y: 400 };
  const hosts = { ...first, ...makeHosts(9, 4) };
  const later = placeHosts(hosts, places, 900);
  expect(later).toMatchObject(places);
  expect(Object.keys(later).sort()).toEqual(Object.keys(hosts).sort());
  // The one that was moved may lie where its owner wants it, so it counts only against the new ones
  expect(findFaults(hosts, later).filter((fault) => Object.keys(first).filter((name) => fault.includes(name)).length < 2)).toEqual([]);
});

test("a host that is found later stands beside the others while there is room", () => {
  let hosts = makeHosts(1);
  let places = placeHosts(hosts, {}, 900);
  for (let count = 2; count <= 3; count += 1) {
    hosts = makeHosts(count);
    places = placeHosts(hosts, places, 900);
  }
  expect(new Set(Object.values(places).map(({ y }) => y)).size).toBe(1);
  expect(findFaults(hosts, places)).toEqual([]);
});

test("a host that has gone leaves no place behind", () => {
  const places = placeHosts(makeHosts(3), {}, 900);
  expect(Object.keys(placeHosts(makeHosts(1), places, 900))).toEqual(Object.keys(makeHosts(1)));
  expect(placeHosts({}, places, 900)).toEqual({});
});

test.each([200, 400, 727, 1500])("the note about a host leaves its middle free and stays in a box of %i", (clientWidth) => {
  for (const offsetWidth of [128, 200]) for (const offsetHeight of [10, 64, 84]) {
    for (let x = 0; x <= clientWidth; x += 25) for (let y = 0; y <= 400; y += 25) {
      const { left, top } = placeNote({ x, y }, { offsetWidth, offsetHeight }, { clientWidth });
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + offsetWidth).toBeLessThanOrEqual(clientWidth);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top >= y + 20 || top + offsetHeight <= y - 20, `${x} ${y}`).toBe(true);
    }
  }
});

test("the box of a host holds its rings and its name", () => {
  const hosts = makeHosts(12);
  const places = placeHosts(hosts, {}, 900);
  Object.entries(hosts).forEach(([name, host]) => {
    const { left, right, top, bottom } = findBox(host, places[name]);
    findBoxes(host, places[name]).forEach((box) => {
      expect(box.left).toBeGreaterThanOrEqual(left);
      expect(box.right).toBeLessThanOrEqual(right);
      expect(box.top).toBeGreaterThanOrEqual(top);
      expect(box.bottom).toBeLessThanOrEqual(bottom);
    });
  });
});

// The rows get wider than the box when there are many hosts, and the hosts are then drawn smaller
test.each([[633, 384], [409, 384], [1014, 384], [1500, 624]])("many hosts fill a box of %i x %i as large as they can", (width, height) => {
  const box = { width, height };
  COUNTS.forEach((count) => {
    const hosts = makeHosts(count);
    const places = fillBox(hosts, box);
    const zoom = findZoom(hosts, places, box);
    expect(findFaults(hosts, places)).toEqual([]);
    // Never smaller than in rows of any other width that the library can draw
    for (let room = width; room <= width / config.view.minZoomLevel; room += 5) {
      expect(zoom, `${count} hosts, rows of ${room}`).toBeGreaterThan(findZoom(hosts, placeHosts(hosts, {}, room), box) - 0.05);
    }
    if (findZoom(hosts, placeHosts(hosts, {}, width), box) === 1) expect(places).toEqual(placeHosts(hosts, {}, width));
  });
});

// The library in the small. The test browser cannot draw, so this keeps how large the hosts are drawn and where the graph begins,
// and changes both as the library does. `room` is the box of the graph.
const { minZoomLevel, maxZoomLevel } = config.view;
const view = { zoom: 1, x: 0, y: 0 };
let room;
let drawn;
const draws = new Set();
const drawing = {
  getRealZoom: () => view.zoom,
  getPan: () => ({ x: view.x, y: view.y }),
  applyAbsoluteZoomLevel(zoom, least, most) {
    const middle = { x: (room.width / 2 - view.x) / view.zoom, y: (room.height / 2 - view.y) / view.zoom };
    view.zoom = Math.max(least, Math.min(zoom, most));
    Object.assign(view, { x: room.width / 2 - middle.x * view.zoom, y: room.height / 2 - middle.y * view.zoom });
  },
  pan: ({ x, y }) => Object.assign(view, { x, y }),
  panBy: ({ x, y }) => Object.assign(view, { x: view.x + x, y: view.y + y }),
};
const library = {
  props: ["nodes", "layouts", "eventHandlers", "configs"],
  created() {
    drawn = this;
    this.configs.view.onSvgPanZoomInitialized(drawing);
  },
  render: () => null,
};
// The hosts of which a part is out of sight
function findCut() {
  const { x, y, zoom } = view;
  const cut = findAllBoxes(drawn.nodes, drawn.layouts.nodes).filter(({ left, right, top, bottom }) => (
    left * zoom + x < 0 || right * zoom + x > room.width || top * zoom + y < 0 || bottom * zoom + y > room.height
  ));
  return [...new Set(cut.map(({ name }) => name.replace(/ \w+$/, "")))];
}
// The window, the menu and the panel do the same to the graph: its box gets another size. The library keeps the middle.
async function resize(size) {
  Object.assign(view, { x: view.x + (size.width - room.width) / 2, y: view.y + (size.height - room.height) / 2 });
  room = size;
  draws.forEach((draw) => draw());
  await flushPromises();
}
// In small steps, and then nothing more happens
async function resizeSlowly(size) {
  const from = room;
  for (const part of [0.5, 1]) await resize({ width: from.width + (size.width - from.width) * part, height: from.height + (size.height - from.height) * part });
  await vi.advanceTimersByTimeAsync(1000);
}

describe("a graph that gets more or less room", () => {
  let wrapper;
  const operation = { id: "op-1", name: "one", state: "running", chain: [], host_group: [] };
  let answer;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(globalThis, "ResizeObserver").mockImplementation(function Observer(draw) {
      this.observe = () => draws.add(draw);
      this.disconnect = () => draws.delete(draw);
    });
    ["clientWidth", "clientHeight"].forEach((name) => vi.spyOn(Element.prototype, name, "get").mockImplementation(() => room[name.slice(6).toLowerCase()]));
  });
  afterEach(() => {
    wrapper.unmount();
    expect(draws.size).toBe(0);
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  function setHosts(count, most) {
    const hosts = makeHosts(count, 0, most);
    answer = {
      hosts: Object.fromEntries(Object.keys(hosts).map((host) => [host, { host, platform: "linux", reachable_hosts: [], host_ip_addrs: [] }])),
      agents: Object.fromEntries(Object.entries(hosts).flatMap(([host, { agents }]) => agents.map((agent, index) => [`${host} ${index}`, { ...agent, host, paw: `${index}`, privilege: "User" }]))),
    };
  }
  async function open(count, size, most) {
    room = size;
    Object.assign(view, { zoom: 1, x: 0, y: 0 });
    setHosts(count, most);
    wrapper = mount(Graph, {
      global: {
        plugins: [createTestingPinia({ createSpy: vi.fn, initialState: { operationStore: { operations: { "op-1": structuredClone(operation) }, selectedOperationID: "op-1" } } })],
        provide: { $api: { get: async () => ({ data: answer }) } },
        stubs: { "v-network-graph": library },
      },
    });
    await flushPromises();
  }
  const PANEL = 288 - 64;
  async function choose(node) {
    drawn.eventHandlers["node:click"]({ node });
    await flushPromises();
    await resizeSlowly({ ...room, width: room.width - PANEL });
  }
  async function closePanel() {
    await wrapper.find(".sidebar-header button").trigger("click");
    await resizeSlowly({ ...room, width: room.width + PANEL });
  }
  const places = () => JSON.parse(JSON.stringify(drawn.layouts.nodes));
  const names = () => Object.keys(drawn.nodes);

  // The graph beside the menu, in the smallest window, in one of an ordinary size and in the largest
  const SIZES = [{ width: 649, height: 399 }, { width: 1030, height: 399 }, { width: 1516, height: 639 }];
  const changes = SIZES.flatMap((from) => SIZES.filter((to) => to !== from).flatMap((to) => [0, 1, 6, 12].map((count) => ({ count, from, to }))));
  test.each(changes)("shows all $count hosts when it goes from $from.width to $to.width pixels and back", async ({ count, from, to }) => {
    await open(count, from);
    expect(findCut()).toEqual([]);
    for (const size of [to, from]) {
      await resizeSlowly(size);
      expect(findCut()).toEqual([]);
      // Smaller letters only when there is no room for the usual ones
      const { width, height } = findSize(drawn.nodes, drawn.layouts.nodes);
      if (width <= size.width - 16 && height <= size.height - 16) expect(view.zoom).toBe(1);
    }
  });

  test.each(SIZES)("shows all hosts beside the panel too, and does not move them: $width pixels", async (size) => {
    await open(12, SIZES.at(-1));
    await resizeSlowly(size);
    const before = places();
    for (const node of names()) {
      await choose(node);
      expect(findCut()).toEqual([]);
      await closePanel();
      expect(findCut()).toEqual([]);
      expect(places()).toEqual(before);
    }
  });

  test.each([1, 6, 12])("shows all %i hosts when the window gets smaller and larger while the panel is open", async (count) => {
    await open(count, SIZES.at(-1));
    await choose(names().at(-1));
    for (const { width, height } of [...SIZES, ...SIZES.toReversed()]) {
      await resizeSlowly({ width: width - PANEL, height });
      expect(findCut()).toEqual([]);
    }
    await closePanel();
    expect(findCut()).toEqual([]);
  });

  test.each([1, 1.4])("keeps a size of %d that was made by hand when the panel opens and closes, and the chosen host in sight", async (zoom) => {
    await open(12, SIZES[0]);
    const usual = view.zoom;
    expect(usual).toBeLessThan(1);
    for (const node of names()) {
      const { x, y } = drawn.layouts.nodes[node];
      drawing.applyAbsoluteZoomLevel(zoom, minZoomLevel, maxZoomLevel);
      // The host is at the right end, where the panel takes the room
      drawing.pan({ x: room.width - 140 * zoom - x * zoom, y: room.height / 2 - y * zoom });
      expect(findCut()).not.toContain(node);
      await choose(node);
      expect(view.zoom).toBe(zoom);
      expect(findCut()).not.toContain(node);
      await closePanel();
      expect(view.zoom).toBe(zoom);
      expect(findCut()).not.toContain(node);
    }
    // Back in the size of the page, it follows the graph again
    drawing.applyAbsoluteZoomLevel(usual, minZoomLevel, maxZoomLevel);
    await resizeSlowly(SIZES[1]);
    expect(findCut()).toEqual([]);
  });

  test.each(SIZES)("shows 20 and 30 hosts at once, and as large as before when it was small for a while: $width pixels", async (size) => {
    for (const count of [20, 30]) {
      await open(count, size, 1);
      expect(findCut()).toEqual([]);
      const zoom = view.zoom;
      await resizeSlowly(SIZES[0]);
      expect(findCut()).toEqual([]);
      await resizeSlowly(size);
      expect(findCut()).toEqual([]);
      expect(view.zoom).toBeGreaterThan(zoom / 1.2);
      wrapper.unmount();
    }
    await open(1, size);
  });

  test("shows the chosen host whole when not all of them fit beside the panel", async () => {
    await open(60, SIZES[0]);
    for (const node of [names()[0], names().at(-1)]) {
      await choose(node);
      expect(findCut()).not.toEqual([]);
      expect(findCut()).not.toContain(node);
      await closePanel();
    }
  });
  test("shows 20 hosts when the window gets smaller while the panel is open", async () => {
    await open(20, SIZES.at(-1), 1);
    await choose(names().at(-1));
    await resizeSlowly({ width: SIZES[0].width - PANEL, height: SIZES[0].height });
    expect(findCut()).toEqual([]);
  });

  test("shows the hosts that an operation finds one after the other, and moves none while there is room", async () => {
    await open(1, SIZES[0], 1);
    let moves = 0;
    const store = useOperationStore();
    for (let count = 2; count <= 24; count += 1) {
      const before = places();
      setHosts(count, 1);
      store.currentOperation.chain.push({ paw: `${count}`, host: `${count}`, facts: [] });
      await vi.advanceTimersByTimeAsync(10000);
      expect(names()).toHaveLength(count);
      expect(findCut(), `${count} hosts`).toEqual([]);
      const after = places();
      if (Object.keys(before).some((name) => before[name].x !== after[name].x || before[name].y !== after[name].y)) moves += 1;
    }
    expect(moves).toBeLessThanOrEqual(3);
  });
});
