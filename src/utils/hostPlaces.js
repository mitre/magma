import config from "@/utils/graphConfig";

// Where the hosts of an operation stand in its graph. The library puts them side by side by the size of their circles alone,
// so the rings of the agents and the names below them would lie on each other. All numbers are units of the graph.
const { normal: circle, label } = config.node;
const MOST_RINGS = 5;
const LINE = 3;
// Between two names or two rings
const FREE = 16;
// A longer name ends in three dots. The note under the mouse and the panel hold all of it.
const MOST_LETTERS = 30;
// The widest names have about this part of the height of a letter for each letter
const LETTER_PART = 0.62;

export const ringsOf = (agents) => agents.slice(0, MOST_RINGS);
export const findRing = (index) => circle.radius + 8 + index * 9;
// How far the circle of a host reaches with its rings
const findReach = ({ agents }) => (agents.length ? findRing(ringsOf(agents).length - 1) + LINE / 2 : circle.radius);
export const shortenName = (name) => (name.length > MOST_LETTERS ? `${name.slice(0, MOST_LETTERS - 1)}…` : name);
// The name begins below the last ring
export const findLabelMargin = (host) => findReach(host) - circle.radius + label.background.padding.vertical + 4;

const findSpan = (host) => Math.max(2 * findReach(host), shortenName(host.name).length * label.fontSize * LETTER_PART + 2 * label.background.padding.horizontal);

// The place of every host, in rows that are no wider than `room`. A host that has a place keeps it. The first ones stand around
// { x: 0, y: 0 }, a later one takes the next free place beside or below them.
export function placeHosts(hosts, places = {}, room = Infinity) {
  const all = Object.values(hosts);
  const across = Math.max(...all.map(findSpan)) + FREE;
  const down = Math.max(...all.map((host) => findReach(host) + circle.radius + findLabelMargin(host))) + 2 * label.fontSize + FREE;
  const most = Math.max(1, Math.floor(room / across));
  const kept = Object.entries(places).filter(([name]) => hosts[name]);
  const taken = kept.map(([, place]) => place);
  const left = taken.length ? Math.min(...taken.map(({ x }) => x)) : ((1 - Math.min(most, all.length)) / 2) * across;
  const top = taken.length ? Math.min(...taken.map(({ y }) => y)) : ((1 - Math.ceil(all.length / most)) / 2) * down;
  let step = 0;
  function findPlace() {
    for (;;) {
      const place = { x: left + (step % most) * across, y: top + Math.floor(step / most) * down };
      step += 1;
      if (taken.every(({ x, y }) => Math.abs(x - place.x) >= across || Math.abs(y - place.y) >= down)) return place;
    }
  }
  return Object.fromEntries([...kept, ...Object.keys(hosts).filter((name) => !places[name]).map((name) => [name, findPlace()])]);
}
