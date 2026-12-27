import config from "@/utils/graphConfig";
import { findLabelMargin, findRing, placeHosts, ringsOf, shortenName } from "@/utils/hostPlaces";

// In the graph of an operation nothing lies on anything else: no circle, no ring of an agent and no name of a host. The test
// makes hosts with short and long names and with few and many agents, and works out what each of them covers. The test
// browser cannot measure a letter, so it takes the widest that names have.
const { normal: circle, label } = config.node;
const WIDEST_LETTER = 0.6 * label.fontSize;

const NAMES = ["pc", "win-dc-01", "mail01.lab.example", "a-very-long-machine-name-without-any-space.corp.internal.example.org", "UBUNTU-WEB-02", "Übung für Zoë"];
const makeHosts = (count, first = 0) => Object.fromEntries(Array.from({ length: count }, (_, index) => {
  const number = first + index;
  const name = `${number}-${NAMES[number % NAMES.length]}`;
  return [name, { name, agents: Array.from({ length: (number * 3) % 8 }, () => ({ trusted: true })) }];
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
function findFaults(hosts, places) {
  const boxes = Object.entries(hosts).flatMap(([name, host]) => findBoxes(host, places[name]).map((box, index) => ({ ...box, name: `${name} ${index ? "name" : "circle"}` })));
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
    const spots = Object.values(places);
    const [left, right] = [Math.min(...spots.map(({ x }) => x)), Math.max(...spots.map(({ x }) => x))];
    // In the middle, and in rows that fit
    expect(left + right).toBeCloseTo(0);
    if (room > 400) expect(right - left).toBeLessThan(room);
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
  // The one that was moved may lie where its owner wants it, so it counts only against the new ones
  expect(findFaults(hosts, later).filter((fault) => Object.keys(first).filter((name) => fault.includes(name)).length < 2)).toEqual([]);
});

test("a host that has gone leaves no place behind", () => {
  const places = placeHosts(makeHosts(3), {}, 900);
  expect(Object.keys(placeHosts(makeHosts(1), places, 900))).toEqual(Object.keys(makeHosts(1)));
  expect(placeHosts({}, places, 900)).toEqual({});
});
