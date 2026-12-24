import { computed, inject, ref } from "vue";

import { useOperationStore } from "@/stores/operationStore";
import { b64DecodeUnicode } from "@/utils/utils";

// Loads the output of a link for the View Output window and its hover popup.
// `getLink` returns the link that is shown now.
export function useLinkOutput(getLink) {
  const $api = inject("$api");
  const operationStore = useOperationStore();

  const stdout = ref("");
  const stderr = ref("");
  // "loading" or "failed" while there is no result to show, otherwise empty.
  const loadState = ref("");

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
    const { id: linkId, output } = getLink();
    if (output !== "True") return;
    loadState.value = "loading";
    try {
      const response = await $api.get(
        `/api/v2/operations/${encodeURIComponent(operationStore.selectedOperationID)}/links/${encodeURIComponent(linkId)}/result`
      );
      // Ignore a reply that arrives after another link was opened.
      if (getLink().id !== linkId) return;
      const result = JSON.parse(b64DecodeUnicode(response.data.result));
      stdout.value = result.stdout;
      stderr.value = result.stderr;
      loadState.value = "";
    } catch (error) {
      console.error("Error getting link results", error);
      // Ignore a failure for another link, or one that arrives after the result.
      if (getLink().id === linkId && loadState.value === "loading") {
        loadState.value = "failed";
      }
    }
  }

  function retryIfFailed() {
    if (loadState.value === "failed") getLinkOutput();
  }

  return { stdout, stderr, emptyText, getLinkOutput, retryIfFailed };
}
