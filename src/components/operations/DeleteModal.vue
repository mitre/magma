<script setup>
import { inject, ref } from "vue";
import { storeToRefs } from "pinia";
import { useOnce } from "@/utils/saving";

import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
import { useOperationStore } from '../../stores/operationStore';
import { useDialog } from "@/utils/dialog";

const $api = inject("$api");
const { changeOnce, isSending } = useOnce();

const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);
const operationStore = useOperationStore();

const card = ref(null);
useDialog(card, () => modals.value.operations.showDelete, () => { modals.value.operations.showDelete = false; });

async function deleteOperation() {
    const isDeleted = await changeOnce("operation", "deleted", () => operationStore.deleteOperation($api, operationStore.selectedOperationID));
    if (isDeleted) modals.value.operations.showDelete = false;
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.operations.showDelete }")
    .modal-background(@click="modals.operations.showDelete = false")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="delete-operation-title")
        header.modal-card-head 
            p#delete-operation-title.modal-card-title Delete Operation?
        .modal-card-body(v-if="operationStore.currentOperation")
            p Are you sure you want to delete the operation "{{ operationStore.currentOperation.name }}"? This cannot be undone.
        footer.modal-card-foot.has-text-right
            button.button(@click="modals.operations.showDelete = false") Cancel 
            button.button.is-danger(:class="{ 'is-loading': isSending() }" @click="deleteOperation()") 
                span.icon
                    font-awesome-icon(icon="fa-trash")
                span Delete
            
</template>

<style scoped>
.modal-card-foot {
    display: block;
}
</style>
