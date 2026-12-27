<script setup>
import { inject, ref } from "vue";
import { storeToRefs } from "pinia";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
import { useOperationStore } from "../../stores/operationStore";
import { useDialog } from "@/utils/dialog";
const $api = inject("$api");
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);
const operationStore = useOperationStore();
let reportType = ref(1);
let isAgentOutput = ref(false);

const card = ref(null);
useDialog(card, () => modals.value.operations.showDownload, () => { modals.value.operations.showDownload = false; });

async function downloadOperation() {
  const isMade = await operationStore.downloadOperationInfo(
    $api,
    reportType.value,
    operationStore.selectedOperationID,
    isAgentOutput.value
  );
  if (isMade) modals.value.operations.showDownload = false;
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.operations.showDownload }")
    .modal-background(@click="modals.operations.showDownload = false")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="download-report-title")
        header.modal-card-head 
            p#download-report-title.modal-card-title Operation Reports
        .modal-card-body
            form(@submit.prevent)
                .field.is-horizontal 
                    label.label.checkbox
                        input(type="checkbox" v-model="isAgentOutput")
                        span.ml-2 Include agent output 
                .field.is-flex.is-flex-wrap-wrap
                    label.label.mr-4
                        input.is-checkradio(:checked="reportType == 0 ? true : false" type="radio" @click="reportType = 0")
                        span.ml-2 Full Report
                    label.label.mr-4
                        input.is-checkradio(:checked="reportType == 1 ? true : false" type="radio" @click="reportType = 1")
                        span.ml-2 Event Logs
                    label.label.mr-4
                        input.is-checkradio(:checked="reportType == 2 ? true : false" type="radio" @click="reportType = 2")
                        span.ml-2 CSV
        footer.modal-card-foot.has-text-right
            button.button(@click="modals.operations.showDownload = false") Cancel 
            button.button.is-primary(@click="downloadOperation()") 
                span.icon
                    font-awesome-icon(icon="fa-download")
                span Download     
</template>

<style scoped>
.modal-card-foot {
  display: block;
}
</style>
