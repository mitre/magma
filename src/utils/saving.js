import { ref } from "vue";

const SLOW = 1000;

// The changes on their way to the server: the last one of each object
const queues = new Map();

// Closing or reloading the page would stop them, so the browser asks before
function askFirst(event) {
  event.preventDefault();
  // For older browsers
  event.returnValue = true;
}

// The changes of one object go one after the other, so that none undoes the one before. They go on when their part leaves the page.
export function saveInTurn(id, save) {
  if (!queues.size) window.addEventListener("beforeunload", askFirst);
  const turn = (queues.get(id) ?? Promise.resolve()).then(save);
  const end = turn.catch(() => {}).then(() => {
    if (queues.get(id) === end) queues.delete(id);
    if (!queues.size) window.removeEventListener("beforeunload", askFirst);
  });
  queues.set(id, end);
  return turn;
}

// `isSlow` while one of the promises given to `watchSlow` takes longer than people wait without a sign
export function useSlow() {
  const isSlow = ref(false);
  let count = 0;
  let timer;
  async function watchSlow(promise) {
    if (!count) timer = setTimeout(() => (isSlow.value = true), SLOW);
    count += 1;
    try {
      return await promise;
    } finally {
      count -= 1;
      if (!count) {
        clearTimeout(timer);
        isSlow.value = false;
      }
    }
  }
  return { isSlow, watchSlow };
}

// Whether somebody could see the element: it is on the page and nothing around it is folded up
export function isShown(element) {
  if (!element?.isConnected) return false;
  for (let part = element; part; part = part.parentElement) if (getComputedStyle(part).display === "none") return false;
  return true;
}
