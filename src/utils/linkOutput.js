import { computed, inject, onMounted, ref, watch } from "vue";

import { useOperationStore } from "@/stores/operationStore";
import { limitTime, usePacedLoad } from "@/utils/liveUpdates";
import { b64DecodeUnicode } from "@/utils/utils";

/*
 * The facts and the output of a link for the View Output window and its hover popup.
 *   getLink  returns the link that is shown now
 *   isShown  returns true while somebody can see the window or the popup
 */
export function useLinkOutput(getLink, isShown) {
  const $api = inject("$api");
  const operationStore = useOperationStore();

  const stdout = ref("");
  const stderr = ref("");
  // "loading" or "failed" while there is no result to show, otherwise empty.
  const loadState = ref("");
  // A request that is never answered has failed after a while.
  const limit = limitTime();

  const emptyText = computed(() => {
    if (loadState.value === "loading") return "Loading…";
    if (loadState.value === "failed") return "Could not be loaded";
    return "Nothing to show";
  });

  async function getLinkOutput() {
    // The window is reused for every link: clear the previous link's output so it
    // is never shown under this one while the result loads or if loading fails.
    stdout.value = "";
    stderr.value = "";
    loadState.value = "";
    const link = getLink();
    if (link.output !== "True") return;
    loadState.value = "loading";
    try {
      const response = await limit((options) => (
        $api.get(`/api/v2/operations/${encodeURIComponent(operationStore.selectedOperationID)}/links/${encodeURIComponent(link.id)}/result`, options)
      ));
      // Ignore a reply that arrives after another link was opened.
      if (getLink().id !== link.id) return;
      const result = JSON.parse(b64DecodeUnicode(response.data.result));
      stdout.value = result.stdout;
      stderr.value = result.stderr;
      loadState.value = "";
    } catch (error) {
      console.error("Error getting link results", error);
      // Ignore a failure for another link, or one that arrives after the result.
      if (getLink().id === link.id && loadState.value === "loading") {
        loadState.value = "failed";
      }
    }
  }

  onMounted(getLinkOutput);
  // Watch the id: while an operation runs, a change replaces the link object, and
  // reopening the same link should keep the output already loaded.
  watch(() => getLink().id, getLinkOutput);
  // Opening the same link again after a failed load tries again. "post" runs this
  // after the link has changed, so opening another link only asks for that one.
  watch(isShown, (isOpen) => isOpen && loadState.value === "failed" && getLinkOutput(), { flush: "post" });

  // The page hears of a new fact and of a new value. The score of a fact also changes with the results of other steps, and
  // that is no news about this one. So the facts are loaded again while somebody looks at them.
  const facts = ref(getLink().facts);
  watch(() => getLink().facts, (now) => (facts.value = now));
  const loadFactsAgain = usePacedLoad(async (options) => {
    if (!isShown()) return true;
    const link = getLink();
    try {
      const { data } = await $api.get(`/api/v2/operations/${encodeURIComponent(operationStore.selectedOperationID)}/links/${encodeURIComponent(link.id)}`, options);
      // The page can have heard of something newer meanwhile
      if (getLink().facts === link.facts) facts.value = data.facts ?? link.facts;
      return true;
    } catch (error) {
      console.error("Error getting the facts of a link", error);
      // It is gone, and the window about it can still be open
      return error.response?.status === 404;
    }
  });
  watch([isShown, () => getLink().id, () => operationStore.currentOperation?.chain], () => isShown() && loadFactsAgain(getLink().id), { immediate: true });

  return { facts, stdout, stderr, emptyText };
}
