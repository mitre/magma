import { inject, onBeforeUnmount, onMounted, ref, toRaw, watch } from "vue";

import { describeError } from "@/utils/errorUtil";

// All in seconds
const FIRST_PAUSE = 10; // before the page loads again while there are no live updates. Each time it is twice as long
const LONGEST_PAUSE = 60;
const LOAD_PAUSE = 5; // between two loads of something that the server works out from all steps, such as the report of the results
const PATIENCE = 60; // without an answer the connection counts as broken. A server that needs longer, or has a longer time set, gets more
const LONGEST_PATIENCE = 240;
const FIRST_PATIENCE = 10; // the same for a question without a marker, because the server answers that one at once

// Nobody looks at a hidden tab, so it asks for nothing
const isVisible = () => document.visibilityState !== "hidden";

// Gives each request a time limit, twice what the one before has taken: the server can be slow, or the answer long.
// Returns a function that gets the request, a function that takes the options for the request
export function limitTime() {
  let patience = PATIENCE;
  return async (request) => {
    const start = Date.now();
    try {
      return await request({ timeout: patience * 1000 });
    } finally {
      patience = Math.min(Math.max(PATIENCE, (2 * (Date.now() - start)) / 1000), LONGEST_PATIENCE);
    }
  };
}

// The page that keeps up with the server now
let current = null;

/*
 * For a store that asks for something itself which the open page keeps up to date. Called before the request, it gives a
 * function to call when the answer is in the store: the page may have got newer changes meanwhile and asks for them again.
 *   kind  "operations" or "agents"
 */
export function noteRequest(kind) {
  const page = current?.kind === kind ? current : null;
  const place = page?.getPlace();
  return () => page?.goBackTo(place);
}

// After a change by the user, and when somebody opens a list or comes back to the page. Live updates tell what is new by themselves.
// Without them the page loads at once.
export const showNow = () => current?.loadNow();

/*
 * The list with each changed object in the place of the old one, and new ones at the end. All others stay the same objects.
 *   key  the field that holds the id
 *   ids  what is in the list now, in this order, if the server has told it
 * Gives `list` itself when nothing is different.
 */
export function takeOver(list, changed, key, ids) {
  const items = new Map([...toRaw(list), ...changed].map((item) => [item[key], item]));
  const all = ids ? ids.filter((id) => items.has(id)).map((id) => items.get(id)) : [...items.values()];
  return changed.length || all.length !== list.length || all.some((item, index) => item[key] !== list[index][key]) ? all : list;
}

/*
 * Keeps a page up to date while it is open and visible. The server answers a question for changes when there are some, so the
 * page asks for nothing on a timer. Only without live updates it loads everything again from time to time.
 *   kind       "operations" or "agents": what the page shows
 *   load       loads all of them
 *   loadOne    loads one by its id
 *   apply      takes over an answer of the server. Returns the ids of those that are not here, or not with all their steps
 *   getOpened  returns the id of the operation whose steps are on the page
 * `load` and `loadOne` get the options for their request as the last argument, and throw its error. Returns the line that tells
 * when the page is not up to date.
 */
export function useLiveUpdates({ kind, load, loadOne, apply, getOpened = () => "" }) {
  const $api = inject("$api");
  const problem = ref("");

  // How far the page has got: the marker of the last answer. A higher number is later.
  let place = { marker: null, number: 0 };
  let lastNumber = 0;
  // The operation that is here with all its steps
  let complete = "";
  // The ids of those that the server has told, but that are not here, or not with all their steps
  let missing = [];
  // The kinds of access that the user has
  let access;
  // What there is now, from an answer that was not the last one
  let ids;
  // When the server has told last what there is. It tells it again only if it is not the same as at the marker.
  let numberOfIds = 0;
  let patience = PATIENCE;
  let longestWait = 0;
  let pause = FIRST_PAUSE;
  let hasFailed = false;
  // Why there are no live updates
  let reason = "";
  let mustLoad = false;
  let hasEnded = false;
  let hasLeft = false;
  let isRunning = false;
  let isAsking = false;
  let isPausing = false;
  let round = new AbortController();

  const moveTo = (marker) => (place = { marker, number: (lastNumber += 1) });
  const page = {
    kind,
    getPlace: () => place,
    goBackTo(earlier) {
      if (earlier.number >= place.number) return;
      // Without a marker the page loads everything
      place = { marker: earlier.number < numberOfIds ? null : earlier.marker, number: earlier.number };
      if (isAsking) round.abort();
    },
    loadNow() {
      if (!hasFailed && !isPausing) return;
      mustLoad = hasFailed;
      round.abort();
    },
  };

  // Resolves to nothing when there is something else to do first
  async function ask() {
    const { signal } = round;
    const start = Date.now();
    isAsking = true;
    try {
      const { data } = await $api.post("/api/v2/changes", { since: place.marker, kinds: [kind], operation: getOpened() || null }, {
        signal, timeout: (place.marker ? patience : FIRST_PATIENCE) * 1000,
      });
      longestWait = Math.max(longestWait, (Date.now() - start) / 1000);
      patience = Math.max(PATIENCE, 2 * longestWait);
      return data;
    } catch (error) {
      if (signal.aborted) return undefined;
      if (error.code === "ECONNABORTED") patience = Math.max(patience, 2 * PATIENCE);
      throw error;
    } finally {
      isAsking = false;
    }
  }

  const limit = limitTime();
  async function loadAll() {
    await limit(load);
    complete = getOpened();
    missing = [];
  }

  // Resolves to false when there is something else to do first
  async function loadPart(id) {
    const { signal } = round;
    try {
      await limit((options) => loadOne(id, { ...options, signal }));
    } catch (error) {
      if (signal.aborted) return false;
      // It was deleted meanwhile. The next answer tells.
      if (error.response?.status !== 404) throw error;
    }
    return true;
  }

  async function sleep(seconds) {
    const { signal } = round;
    isPausing = true;
    await new Promise((resolve) => {
      if (signal.aborted) return resolve();
      const timer = setTimeout(resolve, seconds * 1000);
      signal.addEventListener("abort", () => (clearTimeout(timer), resolve()));
    });
    isPausing = false;
  }

  function showWorking(seconds) {
    hasFailed = false;
    reason = "";
    pause = FIRST_PAUSE;
    problem.value = seconds ? `Too many pages are open for live updates. This one asks every ${seconds} seconds.` : "";
  }

  async function takeRound() {
    if (mustLoad) {
      mustLoad = false;
      return reason ? loadAndWait() : loadAll();
    }
    const opened = getOpened();
    if (place.marker && opened !== complete) {
      // The server tells only what changes from here on
      if (!opened || (await loadPart(opened))) complete = opened;
      return undefined;
    }
    if (place.marker && missing.length) {
      if (await loadPart(missing[0])) missing.shift();
      return undefined;
    }
    const { signal } = round;
    const askedFrom = place;
    const answer = await ask();
    if (signal.aborted || place !== askedFrom) return undefined;
    if (access && access !== String(answer.access)) {
      // Somebody else has logged in from another tab. Nothing of the last user stays.
      hasEnded = true;
      return window.location.reload();
    }
    access = String(answer.access);
    if (answer.reset) {
      ids = undefined;
      // The marker is older than what is loaded now, so that nothing is missed in between
      await loadAll();
      moveTo(answer.cursor);
      return showWorking(0);
    }
    ids = answer.ids ?? ids;
    const incomplete = apply({ ...answer, ids: answer.more ? undefined : ids });
    moveTo(answer.cursor);
    if (answer.ids) numberOfIds = place.number;
    showWorking(answer.pause);
    if (answer.more) return undefined;
    ids = undefined;
    missing = incomplete;
    return answer.pause ? sleep(answer.pause) : undefined;
  }

  function endWithLogin(error) {
    if (error.response?.status !== 401) return false;
    hasEnded = true;
    problem.value = `${describeError(error)} Log in again to see what is new.`;
    return true;
  }

  // In place of live updates
  async function loadAndWait() {
    problem.value = `No live updates. ${reason} This page loads again in ${pause} seconds.`;
    try {
      await loadAll();
    } catch (error) {
      if (endWithLogin(error)) return;
      console.error("Error loading the page again", error);
    }
    await sleep(pause);
    pause = Math.min(pause * 2, LONGEST_PAUSE);
  }

  async function goOnAfter(error) {
    if (endWithLogin(error)) return;
    // The connection can break while a question waits. The next one shows if the server is still there.
    const isFirst = place.marker && !hasFailed;
    hasFailed = true;
    if (isFirst) return;
    // The page loads everything anyway. Without a marker the server answers at once when it is there again.
    place = { marker: null, number: place.number };
    reason = describeError(error);
    await loadAndWait();
  }

  const isWanted = () => !hasLeft && !hasEnded && isVisible();
  async function run() {
    if (isRunning) return;
    isRunning = true;
    while (isWanted()) {
      round = new AbortController();
      try {
        await takeRound();
      } catch (error) {
        await goOnAfter(error);
      }
    }
    isRunning = false;
  }
  function goOn() {
    // There can be a new login from another tab, and then the page starts anew
    if (hasEnded) place = { marker: null, number: place.number };
    hasEnded = false;
    round.abort();
    run();
  }

  onMounted(() => {
    current = page;
    document.addEventListener("visibilitychange", goOn);
    // From another window or program
    window.addEventListener("focus", page.loadNow);
    run();
  });
  onBeforeUnmount(() => {
    hasLeft = true;
    if (current === page) current = null;
    document.removeEventListener("visibilitychange", goOn);
    window.removeEventListener("focus", page.loadNow);
    round.abort();
  });
  // At once, because an answer for the operation before can be on its way
  watch(getOpened, goOn, { flush: "sync" });

  return problem;
}

/*
 * For a part of a page that has to load something anew after changes: at once, but only one request at a time and one in a few
 * seconds, however many changes there are. Returns a function to call after each change.
 *   load  asks for it, with the options that it gets for the request. It throws nothing. When it returns false, it is called
 *         again after a while
 * The function takes the id of what is shown. For another one it does not wait.
 */
export function usePacedLoad(load) {
  let turn = 0;
  let shownId = null;
  let isOutdated = false;
  let timer;
  let wake;
  const limit = limitTime();
  const stop = () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", wake);
  };
  onBeforeUnmount(() => {
    turn += 1;
    stop();
  });
  return async function loadAgain(id) {
    isOutdated = true;
    if (id === shownId) return;
    shownId = id;
    const own = (turn += 1);
    stop();
    for (let seconds = LOAD_PAUSE; isOutdated; ) {
      isOutdated = false;
      const pause = new Promise((resolve) => (timer = setTimeout(resolve, seconds * 1000)));
      const isDone = (await limit(load)) !== false;
      isOutdated ||= !isDone;
      seconds = isDone ? LOAD_PAUSE : Math.min(seconds * 2, LONGEST_PAUSE);
      await pause;
      if (own !== turn) return;
      if (!isVisible()) await new Promise((resolve) => document.addEventListener("visibilitychange", (wake = resolve), { once: true }));
    }
    shownId = null;
  };
}
