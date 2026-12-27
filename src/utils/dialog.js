import { nextTick, onUnmounted, watch } from "vue";

// The open windows. Only the last one, which lies on top, follows the keyboard
const openWindows = [];

const FIELD = "input:not([disabled]), select:not([disabled])";
const FOCUSABLE = `a[href], button:not([disabled]), ${FIELD}, textarea:not([disabled]), summary, [tabindex="0"]`;

// Gives the focus back to a button. A menu or a pop-up around the button stays closed until the focus comes again.
function focusAgain(button) {
  const popup = button.closest(".dropdown");
  const open = () => popup?.removeAttribute("data-closed");
  popup?.setAttribute("data-closed", "");
  popup?.addEventListener("focusout", open, { once: true });
  button.focus();
  // It was hidden or switched off
  if (document.activeElement !== button) open();
}

/*
 * Keyboard use of a modal window: the focus goes to the first field of the window, or to `start`, and stays in
 * the window, Escape closes it, and the focus goes back to where it was, or to the menu that held it.
 *   element  ref of the window
 *   isOpen   function that tells if the window is open
 *   start    ref of an element before the first field, with tabindex="-1". A window can also give the focus to such an element later
 */
export function useDialog(element, isOpen, close, start) {
  let opener = null;

  function onKeydown(event) {
    if (openWindows.at(-1) !== element) return;
    if (event.key === "Escape") {
      close();
    } else if (event.key === "Tab") {
      const fields = [...element.value.querySelectorAll(FOCUSABLE)];
      const [from, to] = event.shiftKey ? [fields[0], fields[fields.length - 1]] : [fields[fields.length - 1], fields[0]];
      const isAtStart = event.shiftKey && document.activeElement.compareDocumentPosition(fields[0]) & Node.DOCUMENT_POSITION_FOLLOWING;
      if (document.activeElement !== from && !isAtStart && element.value.contains(document.activeElement)) return;
      event.preventDefault();
      to.focus();
    }
  }

  function release() {
    document.removeEventListener("keydown", onKeydown);
    if (openWindows.includes(element)) openWindows.splice(openWindows.indexOf(element), 1);
    if (opener) focusAgain(opener);
    // An item of a menu is hidden by now, so the button that opens the menu gets the focus
    const trigger = opener?.closest(".dropdown")?.querySelector(".dropdown-trigger button");
    if (trigger && document.activeElement !== opener) focusAgain(trigger);
    opener = null;
  }

  watch(
    isOpen,
    async (open) => {
      if (!open) return release();
      opener = document.activeElement;
      document.addEventListener("keydown", onKeydown);
      openWindows.push(element);
      await nextTick();
      (start?.value ?? element.value?.querySelector(FIELD) ?? element.value?.querySelector(FOCUSABLE))?.focus();
    },
    { immediate: true }
  );

  onUnmounted(release);
}
