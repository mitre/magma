import { toRaw } from "vue";
import { describeError, showError } from "@/utils/errorUtil";

// Counts the requests and the changes of all lists: a higher number is later
let count = 0;

/*
 * For something that is read again and again and is not a list. Each request and each change takes a turn:
 *   const isLast = takeTurn();
 * Later isLast() tells if nothing came after it. The answer to an older request is not used.
 */
export function makeTurns() {
  let last = 0;
  return () => {
    const own = (last += 1);
    return () => own === last;
  };
}

/*
 * A list of a store that is read again and again. The answers can come in another order than the requests, and somebody can
 * save, make or delete an object while an answer is on its way. The list then shows what is latest, not what came last.
 *   name  of the list in the store: an array, or an object with the ids as keys
 *   idOf  function that gives the id of an object
 *   title what people call the list. When it could not be read, the page says so. Without it the caller has to
 */
export function serverList(name, idOf, title) {
  // By store: the request that the list comes from, and the last change of each object
  const states = new WeakMap();
  function stateOf(store) {
    if (!states.has(toRaw(store))) states.set(toRaw(store), { shown: 0, changes: new Map() });
    return states.get(toRaw(store));
  }

  return {
    /*
     *   ask       sends the request
     *   stays     function that tells for an id if its object stays when the server has it no longer, because somebody works with it
     *   isSilent  for a page that shows at the place of the list why it could not be read
     * Throws the error of the request, but not when the list is newer than this request.
     */
    async read(store, ask, { stays = () => false, isSilent = false } = {}) {
      const state = stateOf(store);
      const asked = (count += 1);
      let items;
      try {
        items = (await ask()).data;
      } catch (error) {
        if (asked < state.shown) return;
        if (title && !isSilent) showError(`The list of ${title} could not be read. ${describeError(error)}`);
        throw error;
      }
      if (asked < state.shown) return;
      state.shown = asked;
      state.changes.forEach((changed, id) => changed < asked && state.changes.delete(id));

      const list = toRaw(store[name]);
      const known = new Map(Object.values(list).map((item) => [idOf(item), toRaw(item)]));
      const given = new Set(items.map(idOf));
      // What was changed after the request is later than the answer
      const isLater = (id) => state.changes.has(id);
      const all = items.filter((item) => !isLater(idOf(item)) || known.has(idOf(item))).map((item) => (isLater(idOf(item)) ? known.get(idOf(item)) : item));
      known.forEach((item, id) => !given.has(id) && (isLater(id) || stays(id)) && all.push(item));
      store[name] = Array.isArray(list) ? all : Object.fromEntries(all.map((item) => [idOf(item), item]));
    },

    // Asks for one object of the list, or changes it: the answer is the object
    async readOne(store, id, ask) {
      const { changes } = stateOf(store);
      const asked = (count += 1);
      const { data } = await ask();
      if (asked < Math.max(stateOf(store).shown, changes.get(id) ?? 0)) return;
      this.keep(store, data);
      changes.set(id, asked);
    },

    // Puts an object that was saved or made into the list, a new one at `place` or at the end
    keep(store, item, place) {
      const list = store[name];
      const id = idOf(item);
      stateOf(store).changes.set(id, (count += 1));
      if (!Array.isArray(list)) {
        list[id] = item;
        return;
      }
      const index = list.findIndex((known) => idOf(known) === id);
      if (index >= 0) list[index] = item;
      else list.splice(place ?? list.length, 0, item);
    },

    // Takes an object that was deleted out of the list
    drop(store, id) {
      const list = store[name];
      stateOf(store).changes.set(id, (count += 1));
      if (!Array.isArray(list)) {
        delete list[id];
        return;
      }
      const index = list.findIndex((item) => idOf(item) === id);
      if (index >= 0) list.splice(index, 1);
    },
  };
}
