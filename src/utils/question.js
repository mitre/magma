import { h, onMounted, onUnmounted, render, watch } from "vue";

import ConfirmModal from "@/components/core/ConfirmModal.vue";

/*
 * Returns a function that asks something in a window above the page. It takes the texts of ConfirmModal.vue and resolves to true
 * when the person agrees. The question goes with the part that has asked it.
 */
export function useQuestion() {
  let end = () => {};
  onUnmounted(() => end(false));
  return (texts) => new Promise((resolve) => {
    end(false);
    const place = document.body.appendChild(document.createElement("div"));
    end = (isAgreed) => {
      end = () => {};
      render(null, place);
      place.remove();
      resolve(isAgreed);
    };
    render(h(ConfirmModal, { ...texts, onAnswer: (isAgreed) => end(isAgreed) }), place);
  });
}

/*
 * The `close` for useDialog() in a window that forgets its fields when it closes: it asks first when somebody has written or
 * chosen something there. The other arguments are those of useDialog(). `isOpen` can also tell if the window shows the step that
 * is worth a question.
 * A window that stays open after it was saved calls noteSaved() of the result.
 */
export function useCloseQuestion(element, isOpen, close) {
  const ask = useQuestion();
  let isChanged = false;
  const note = ({ target }) => { isChanged ||= Boolean(isOpen() && element.value?.contains(target)); };
  onMounted(() => document.addEventListener("input", note, true));
  onUnmounted(() => document.removeEventListener("input", note, true));
  watch(isOpen, () => { isChanged = false; });
  async function closeOrAsk() {
    if (!isChanged) return close();
    const isAgreed = await ask({ title: "Close without saving?", text: "What you have entered here is lost then.", stay: "Go on editing", action: "Close" });
    return isAgreed && isOpen() ? close() : undefined;
  }
  return Object.assign(closeOrAsk, { noteSaved: () => { isChanged = false; } });
}
