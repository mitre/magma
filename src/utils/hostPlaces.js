import config from "@/utils/graphConfig";

// Where the hosts of an operation stand in its graph. The library puts them side by side by the size of their circles alone,
// so the rings of the agents and the names below them would lie on each other. All numbers are units of the graph.
const { normal: circle, label } = config.node;
const MOST_RINGS = 5;
const LINE = 3;
// Between two names or two rings
const FREE = 12;
// From the middle of a host to the note about it
const NOTE_AWAY = 26;
// A longer name ends in three dots. The note under the mouse and the panel hold all of it.
const MOST_LETTERS = 30;
// How much of its height a letter is wide, in the widest names
const LETTER_PART = 0.62;

export const ringsOf = (agents) => agents.slice(0, MOST_RINGS);
export const findRing = (index) => circle.radius + 8 + index * 9;
// How far the circle of a host reaches with its rings
const findReach = ({ agents }) => (agents.length ? findRing(ringsOf(agents).length - 1) + LINE / 2 : circle.radius);
export const shortenName = (name) => (name.length > MOST_LETTERS ? `${name.slice(0, MOST_LETTERS - 1)}…` : name);
// The name begins below the last ring
export const findLabelMargin = (host) => findReach(host) - circle.radius + label.background.padding.vertical + 4;

// What a host covers around its place: as much to the left as to the right, and more below than above
function measure(host) {
  const { vertical, horizontal } = label.background.padding;
  return {
    half: Math.max(findReach(host), (shortenName(host.name).length * label.fontSize * LETTER_PART) / 2 + horizontal),
    above: findReach(host),
    below: circle.radius + findLabelMargin(host) + label.fontSize + vertical,
  };
}
const boxOf = ({ half, above, below }, { x, y }) => ({ left: x - half, right: x + half, top: y - above, bottom: y + below });
export const findBox = (host, place) => boxOf(measure(host), place);
const most = (list, name) => Math.max(...list.map((item) => item[name]));
const least = (list, name) => Math.min(...list.map((item) => item[name]));

// The box around all hosts
export function findBounds(hosts, places) {
  const boxes = Object.entries(hosts).map(([name, host]) => findBox(host, places[name]));
  return { left: least(boxes, "left"), right: most(boxes, "right"), top: least(boxes, "top"), bottom: most(boxes, "bottom") };
}
export function findSize(hosts, places) {
  const { left, right, top, bottom } = findBounds(hosts, places);
  return { width: right - left, height: bottom - top };
}
// How large the hosts can be drawn so that all of them are in sight in a box, but not larger than usual
export function findZoom(hosts, places, { width, height }) {
  const size = findSize(hosts, places);
  return Math.min(1, width / size.width, height / size.height);
}

// All hosts in rows, one row below the other, around { x: 0, y: 0 }
function placeAll(hosts, room) {
  const rows = [];
  const findWidth = (row) => row.reduce((sum, { half }) => sum + 2 * half + FREE, -FREE);
  Object.entries(hosts).forEach(([name, host]) => {
    const part = { name, ...measure(host) };
    if (!rows.length || findWidth([...rows.at(-1), part]) > room) rows.push([part]);
    else rows.at(-1).push(part);
  });
  const places = {};
  let y = -rows.reduce((sum, row) => sum + most(row, "above") + most(row, "below") + FREE, -FREE) / 2;
  rows.forEach((row) => {
    let x = -findWidth(row) / 2;
    y += most(row, "above");
    row.forEach(({ name, half }) => {
      places[name] = { x: x + half, y };
      x += 2 * half + FREE;
    });
    y += most(row, "below") + FREE;
  });
  return places;
}

// New places for all hosts, so that they are drawn as large as a box allows. Many hosts need rows that are wider than the box,
// else there would be more rows than it is high.
const TRIES = 12;
export function fillBox(hosts, box) {
  let best;
  for (let index = 0; index <= TRIES; index += 1) {
    const zoom = 1 - ((1 - config.view.minZoomLevel) * index) / TRIES;
    const places = placeAll(hosts, box.width / zoom);
    const drawn = findZoom(hosts, places, box);
    if (!best || drawn > best.drawn) best = { places, drawn };
    // Wider rows make them only smaller
    if (drawn >= zoom) break;
  }
  return best.places;
}

// The place of every host, in rows that are no wider than `room`. A host that has a place keeps it. A later one stands at the end
// of a row that has room for it, or below them all.
export function placeHosts(hosts, before = {}, room = Infinity) {
  const kept = Object.keys(before).filter((name) => hosts[name]);
  if (!kept.length) return placeAll(hosts, room);
  const places = Object.fromEntries(kept.map((name) => [name, before[name]]));
  const boxes = kept.map((name) => boxOf(measure(hosts[name]), places[name]));
  const left = least(boxes, "left");
  Object.keys(hosts).filter((name) => !places[name]).forEach((name) => {
    const size = measure(hosts[name]);
    const ends = [...new Set(Object.values(places).map(({ y }) => y))].sort((one, other) => one - other).map((y) => {
      const beside = boxes.filter(({ top, bottom }) => top < y + size.below && bottom > y - size.above);
      return { x: most(beside, "right") + FREE + size.half, y };
    });
    places[name] = ends.find(({ x }) => x + size.half - left <= room) ?? { x: left + size.half, y: most(boxes, "bottom") + FREE + size.above };
    boxes.push(boxOf(size, places[name]));
  });
  return places;
}

// The corner of the note about the host at `point`: above it, or below when there is no room, and always inside the box of the graph
export function placeNote({ x, y }, { offsetWidth, offsetHeight }, { clientWidth }) {
  const above = y - NOTE_AWAY - offsetHeight;
  return {
    left: Math.max(0, Math.min(x - offsetWidth / 2, clientWidth - offsetWidth)),
    top: above < 0 ? y + NOTE_AWAY : above,
  };
}
