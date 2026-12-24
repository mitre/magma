import { onBeforeUnmount, onMounted, watch } from "vue";

// Asks for the lists each time it is called, but not while an answer is on its way: a mouse can pass a menu many times.
// After forget() it does not wait for that answer.
export function oneAtATime(read) {
  let reading = null;
  function readAgain() {
    if (reading) return reading;
    const own = read()
      .catch((error) => console.error("Error reading a list again", error))
      .finally(() => { if (reading === own) reading = null; });
    reading = own;
    return own;
  }
  return Object.assign(readAgain, { forget: () => { reading = null; } });
}

/*
 * Reads lists again when a person comes back to this page from another window, another tab or another program: what somebody
 * has made or deleted there is right then. While nobody comes and goes, nothing is asked for.
 *   read  asks for the lists. It must leave alone what somebody writes at the moment
 * Returns a function that does the same when a list opens on the page, such as a menu.
 */
export function useReturn(read) {
  const readAgain = oneAtATime(read);
  // Another tab can come to the front while the address of the browser has the focus: then only the second event comes
  const showOrHide = () => (document.visibilityState === "visible" ? readAgain() : readAgain.forget());
  // An answer that is on its way when somebody leaves can be older than what is done elsewhere
  const events = [[window, "focus", readAgain], [window, "blur", readAgain.forget], [document, "visibilitychange", showOrHide]];
  onMounted(() => events.forEach(([target, name, listener]) => target.addEventListener(name, listener)));
  onBeforeUnmount(() => events.forEach(([target, name, listener]) => target.removeEventListener(name, listener)));
  return readAgain;
}

/*
 * Reads the lists of a page or a window each time a person opens it, and as useReturn() does.
 *   read    as for useReturn(). It gets `true` when the page or the window opens: then nobody has begun anything
 *   isOpen  function that tells if the window is open. A page does not need it. A closed window asks for nothing
 */
export function useFreshLists(read, isOpen = () => true) {
  onMounted(() => (isOpen() ? read(true) : undefined));
  watch(isOpen, (open) => (open ? read(true) : undefined));
  return useReturn(async () => {
    if (isOpen()) await read();
  });
}

// Waits for all of the requests. One that fails does not keep the other lists away.
export async function readAll(...requests) {
  const results = await Promise.allSettled(requests);
  results.filter(({ status }) => status === "rejected").forEach(({ reason }) => console.error("Error reading a list", reason));
}

/*
 * For a form over settings that were read again: the new ones, with what somebody has typed in the meantime.
 *   typed   the fields as they are in the form
 *   before  the fields as the form has got them last
 *   now     the fields that the server has sent now
 */
export function keepTyped(typed, before, now) {
  const isTyped = ([name, value]) => JSON.stringify(value) !== JSON.stringify(before[name]);
  return { ...now, ...Object.fromEntries(Object.entries(typed).filter(isTyped)) };
}
