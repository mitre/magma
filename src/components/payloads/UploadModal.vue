<script setup>
import { ref, inject} from "vue";
import { useAbilityStore } from "../../stores/abilityStore";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
import { storeToRefs } from "pinia";
import { useOnce } from "@/utils/saving";
import { useDialog } from "@/utils/dialog";

const $api = inject("$api");
const { changeOnce, isSending } = useOnce();

const abilityStore = useAbilityStore();
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);

const fileUploadPlaceholder = "No file selected.";
const fileName = ref(fileUploadPlaceholder);
const isFileSelected = ref(false);
const input = ref(null);

const card = ref(null);
useDialog(card, () => modals.value.payloads.showUpload, () => { modals.value.payloads.showUpload = false; });

async function updateFileName($event) {
    if ($event.target.files.length > 0) {
        fileName.value = $event.target.files[0].name;
        isFileSelected.value = true;
    } else {
        isFileSelected.value = false;
    }
}

async function submitFile($event) {
    const file = input.value.files[0];
    // After a refusal the window stays open with the chosen file
    if (!(await changeOnce("payload", "uploaded", () => abilityStore.savePayload($api, file, true, true)))) return;

    fileName.value = fileUploadPlaceholder;
    isFileSelected.value = false;
    modals.value.payloads.showUpload = false;
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.payloads.showUpload }")
    .modal-background(@click="modals.payloads.showUpload = false")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="upload-payload-title")
        header.modal-card-head
            p#upload-payload-title.modal-card-title Upload a payload
        .modal-card-body
            .file.has-name.is-fullwidth
                label.file-label
                    input.file-input(type="file", ref="input", @change="updateFileName")
                    span.file-cta
                        span.file-icon
                            font-awesome-icon(icon="fas fa-upload")
                        span.file-label Choose a file...
                    span.file-name {{ fileName }}
        footer.modal-card-foot.is-flex.is-justify-content-flex-end
            button.button(@click="modals.payloads.showUpload = false") Close
            button.button.is-primary(:class="{ 'is-loading': isSending() }" :disabled="!isFileSelected", @click="submitFile($event)")
                span.icon
                    font-awesome-icon(icon="fas fa-save")
                span Upload
</template>

<style scoped>
.modal-card{
    width: 70%;
}
</style>