import { h, onMounted, onUnmounted, render, watch } from "vue";

import ConfirmModal from "@/components/core/ConfirmModal.vue";

/*
 * Returns a function that asks something in a window above the page. It takes the texts of ConfirmModal.vue and resolves to true
 * when the person agrees. The question goes with the part that has asked it, and withdraw() of the result takes it away before.
 */
export function useQuestion() {
  let end = () => {};
  onUnmounted(() => end(false));
  const ask = (texts) => new Promise((resolve) => {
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
  return Object.assign(ask, { withdraw: () => end(false) });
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
  // A button in the middle of a window adds, chooses or takes out something, unless it only folds a part. Those at the end of the
  // window have a meaning of their own.
  const isChoice = (button) => Boolean(button?.closest(".modal-card-body") && !button.hasAttribute("aria-expanded"));
  const note = ({ type, target }) => {
    if (!isOpen() || !element.value?.contains(target)) return;
    isChanged ||= type === "input" || isChoice(target.closest("button, [role=button]"));
  };
  onMounted(() => ["input", "click"].forEach((type) => document.addEventListener(type, note, true)));
  onUnmounted(() => ["input", "click"].forEach((type) => document.removeEventListener(type, note, true)));
  // A window that closes by itself, after it was saved, takes its question with it
  watch(isOpen, () => {
    isChanged = false;
    ask.withdraw();
  });
  async function closeOrAsk() {
    if (!isChanged) return close();
    const isAgreed = await ask({ title: "Close without saving?", text: "What you have entered here is lost then.", stay: "Go on editing", action: "Close" });
    return isAgreed ? close() : undefined;
  }
  return Object.assign(closeOrAsk, { noteSaved: () => { isChanged = false; } });
}
