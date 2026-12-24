<script setup>
import { ref, inject } from "vue";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
import { storeToRefs } from "pinia";
import { useOnce } from "@/utils/saving";
import { useAdversaryStore } from "../../stores/adversaryStore";
import { useDialog } from "@/utils/dialog";

const $api = inject("$api");
const { changeOnce, isSending } = useOnce();

async function deleteAdversary() {
    if (await changeOnce("adversary", "deleted", () => adversaryStore.deleteAdversary($api))) modals.value.adversaries.showDeleteConfirm = false;
}

const adversaryStore = useAdversaryStore();
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);

const card = ref(null);
useDialog(card, () => modals.value.adversaries.showDeleteConfirm, () => { modals.value.adversaries.showDeleteConfirm = false; });
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.adversaries.showDeleteConfirm }")
    .modal-background(@click="modals.adversaries.showDeleteConfirm = false")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="delete-adversary-title")
        header.modal-card-head 
            p#delete-adversary-title.modal-card-title Delete Adversary
        .modal-card-body 
            br
            p.block Are you sure you want to delete this adversary? This action cannot be undone
            br

        footer.modal-card-foot.is-flex.is-justify-content-flex-end 
            button.button(@click="modals.adversaries.showDeleteConfirm = false") Cancel
            button.button.is-danger(:class="{ 'is-loading': isSending() }" @click="deleteAdversary()")
                span.icon
                    font-awesome-icon(icon="fas fa-trash")
                span Delete
    </template>