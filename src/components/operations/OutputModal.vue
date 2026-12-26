<script setup>
import { ref, computed, watch, onMounted } from "vue";
import { storeToRefs } from "pinia";

import { useLinkOutput } from "@/utils/linkOutput";
import { useDialog } from "@/utils/dialog";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);

const card = ref(null);
useDialog(card, () => modals.value.operations.showOutput, () => { modals.value.operations.showOutput = false; });

const props = defineProps({
  link: Object,
});

const facts = computed(() => props.link.facts);

const { stdout, stderr, emptyText, getLinkOutput, retryIfFailed } =
  useLinkOutput(() => props.link);

// Watch the id: while an operation runs, each list refresh replaces the link
// object, and reopening the same link should keep the output already loaded.
watch(
  () => props.link.id,
  () => getLinkOutput()
);

// Opening the same link again after a failed load tries again. "post" runs this
// after the link has changed, so opening another link only asks for that one.
watch(
  () => modals.value.operations.showOutput,
  (isOpen) => {
    if (isOpen) retryIfFailed();
  },
  { flush: "post" }
);

onMounted(() => {
  getLinkOutput();
});
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.operations.showOutput }")
    .modal-background(@click="modals.operations.showOutput = false")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="link-output-title")
        header.modal-card-head
            p#link-output-title.modal-card-title Link Output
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
