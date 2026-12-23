<script setup>
import { inject, computed, watch, ref, onMounted } from "vue";
import { storeToRefs } from "pinia";

import { useOperationStore } from "../../stores/operationStore";
import { b64DecodeUnicode } from "@/utils/utils";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);

const props = defineProps({
  link: Object,
});

const $api = inject("$api");

const operationStore = useOperationStore();

const facts = computed(() => props.link.facts);

let stdout = ref("");
let stderr = ref("");
// "loading" or "failed" while there is no result to show, otherwise empty.
let loadState = ref("");

const emptyText = computed(() => {
  if (loadState.value === "loading") return "Loading…";
  if (loadState.value === "failed") return "Could not be loaded";
  return "Nothing to show";
});

watch(
  () => props.link,
  () => getLinkOutput()
);

onMounted(() => {
  getLinkOutput();
});

async function getLinkOutput() {
  // The modal is reused for every link: clear the previous link's output so it
  // is never shown under this one while the result loads or if loading fails.
  stdout.value = "";
  stderr.value = "";
  loadState.value = "";
  const linkId = props.link.id;
  if (props.link.output !== "True") return;
  loadState.value = "loading";
  try {
    const response = await $api.get(
      `/api/v2/operations/${operationStore.selectedOperationID}/links/${linkId}/result`
    );
    // Ignore a reply that arrives after another link was opened.
    if (props.link.id !== linkId) return;
    const result = JSON.parse(b64DecodeUnicode(response.data.result));
    stdout.value = result.stdout;
    stderr.value = result.stderr;
    loadState.value = "";
  } catch (error) {
    console.error("Error getting link results", error);
    // Ignore a failure for another link, or one that arrives after the result.
    if (props.link.id === linkId && loadState.value === "loading") {
      loadState.value = "failed";
    }
  }
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.operations.showOutput }")
    .modal-background(@click="modals.operations.showOutput = false")
    .modal-card
        header.modal-card-head
            p.modal-card-title Link Output
        .modal-card-body
          label.label Facts
          .box.p-0(v-if="facts.length")
              table.table.is-fullwidth
                  thead
                      tr
                          th Name
                          th Value
                          th Score
                  tbody
                      tr(v-for="fact in facts")
                          td {{ fact.name }}
                          td {{ fact.value }}
                          td {{ fact.score }}
          span.is-family-monospace.is-size-7(v-else) No facts collected

          label.label.mt-2 Standard Output
          .box.p-0(v-if="stdout")
              pre.m-0.pt-2.pb-2 {{ stdout }}
          span.is-family-monospace.is-size-7(v-else) {{ emptyText }}

          label.label.mt-2 Standard Error
          template
          .box.p-0(v-if="stderr")
              pre.m-0.pt-2.pb-2 {{ stderr }}
          span.is-family-monospace.is-size-7(v-else) {{ emptyText }}
        footer.modal-card-foot.has-text-right
            button.button(@click="modals.operations.showOutput = false") Close 
</template>

<style scoped>
.modal-card {
  width: auto;
}
.modal-card-foot {
  display: block;
}
</style>
