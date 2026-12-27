/*
 * v-pressable: something that takes a click and is no button works with the keyboard as well. Tab reaches it, Enter and Space
 * press it. With v-pressable="false" it stays as it is, for example a name that only some people can press.
 */
export const pressable = {
  mounted(element, { value }) {
    if (value === false) return;
    element.tabIndex = 0;
    // A row stays a row for a screen reader
    if (element.localName !== "tr" && !element.hasAttribute("role")) element.setAttribute("role", "button");
    element.addEventListener("keydown", (event) => {
      if (event.target !== element || !["Enter", " "].includes(event.key)) return;
      event.preventDefault();
      element.click();
    });
  },
};
