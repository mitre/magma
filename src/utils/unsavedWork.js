/*
 * For a store with objects that somebody opens, changes and saves. Nothing that was typed gets lost when another object is
 * opened or while a save is on its way, and the page knows what is saved, however the answers come.
 *
 * The state of such a store has ...noWork(). A text is what the page would send for an object.
 */
export const noWork = () => ({
  // The open object as the server has it, without the saves that are on their way
  savedText: "",
  // By id: objects with changes that were not saved when the user opened another one
  drafts: {},
  // By id, only while saves are on their way: these saves (`waiting`), the oldest first, the object as the server has it
  // without them (`saved`), and the last answer (`data`)
  saves: {},
});

/*
 *   fields  of the store that hold the open object, with the changes
 *   idOf    function that gives its id
 *   textOf  function that gives its text
 *   settle  function that is called when the last answer is there and nothing else was changed. It gets the last answer, or
 *           nothing if no save was made. What the page shows then counts as saved
 */
export function unsavedWork({ fields, idOf, textOf, settle }) {
  // Also while a save is on its way
  const isChanged = (store) => Boolean(idOf(store)) && (Boolean(store.saves[idOf(store)]) || textOf(store) !== store.savedText);

  // After the last answer: what differs from the object as the server has it is not saved. That can be an older text, too,
  // which somebody has put back while the answers were on their way
  function finish(store, id, { waiting, saved, data }) {
    if (waiting.length) return;
    delete store.saves[id];
    // The user may have opened another object in the meantime. When this one has no later changes, the list has it all
    if (idOf(store) !== id) {
      const draft = store.drafts[id];
      if (draft?.text === saved) delete store.drafts[id];
      else if (draft) draft.saved = saved;
      return;
    }
    store.savedText = saved;
    // Somebody may have gone on writing
    if (!isChanged(store)) settle(store, data);
  }

  // For an object that is deleted on the server. An answer to a save of it that comes later changes nothing any more
  function forget(store, id) {
    delete store.drafts[id];
    store.saves[id]?.waiting.splice(0);
    delete store.saves[id];
    if (idOf(store) === id) store.savedText = textOf(store);
  }

  return {
    isChanged,
    forget,

    // Before a new object is asked for. Call the answer with its id. It can have the id of an object that somebody else has
    // deleted and that has changes here: these are not for the new one. What was opened later is the new one itself.
    startNew(store) {
      const known = [idOf(store), ...Object.keys(store.drafts)];
      return (id) => { if (known.includes(id)) forget(store, id); };
    },

    // Before another object is opened, or the same one again. Returns true if that one has changes: they are back then.
    // Otherwise the store shows it as the server has it.
    reopen(store, id) {
      if (isChanged(store)) {
        const work = Object.fromEntries(fields.map((field) => [field, store[field]]));
        store.drafts[idOf(store)] = { work, text: textOf(store), saved: store.savedText };
      }
      const draft = store.drafts[id];
      delete store.drafts[id];
      if (!draft) return false;
      Object.assign(store, draft.work);
      store.savedText = draft.saved;
      return true;
    },

    // `send` sends the open object, `keep` puts the answer into the list. Throws the error of the request.
    async save(store, send, keep) {
      const id = idOf(store);
      const save = { saved: textOf(store) };
      const saves = (store.saves[id] ??= { waiting: [], saved: store.savedText });
      saves.waiting.push(save);
      try {
        const { data } = await send();
        // The answers can come in another order than the saves. After the answer to a later save, an older one says nothing
        if (!saves.waiting.includes(save)) return;
        saves.waiting.splice(0, saves.waiting.indexOf(save) + 1);
        Object.assign(saves, save, { data });
        keep(data);
        finish(store, id, saves);
      } catch (error) {
        if (saves.waiting.includes(save)) {
          saves.waiting.splice(saves.waiting.indexOf(save), 1);
          finish(store, id, saves);
        }
        throw error;
      }
    },
  };
}
