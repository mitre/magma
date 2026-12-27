<script setup>
import { ref, inject } from "vue";
import { toast } from "bulma-toast";
import { useAbilityStore } from "../../stores/abilityStore";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
import { storeToRefs } from "pinia";
import { useDialog } from "@/utils/dialog";
import { describeError, isRefused, showError } from "@/utils/errorUtil";

const $api = inject("$api");

const abilityStore = useAbilityStore();
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);

const card = ref(null);
const file = ref(null);
const isImporting = ref(false);
const importError = ref("");

useDialog(card, () => modals.value.abilities.showImport, closeModal);

function chooseFile({ target }) {
    if (!target.files.length) return;
    file.value = target.files[0];
    importError.value = "";
    // Choosing the same file again must read it again
    target.value = "";
}

function canBeRead(chosen) {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(true);
        reader.onerror = () => resolve(false);
        reader.readAsArrayBuffer(chosen);
    });
}

function explain(error, name, isReadable, most) {
    if (isRefused(error)) return `${name} was not imported. ${describeError(error, most)}`;
    const reason = isReadable ? describeError(error) : "The file cannot be read any more. Choose it again.";
    return `It is not known whether ${name} was imported. Look at the list of abilities before you try again. ${reason}`;
}

async function submitFile() {
    if (isImporting.value) return;
    isImporting.value = true;
    importError.value = "";
    const sent = file.value;
    // Somebody can close the window in the meantime, and open it again for another file
    const isStillHere = () => file.value === sent;
    try {
        const { length } = await abilityStore.importAbilities($api, sent);
        toast({
            message: document.createTextNode(`${length} ${length === 1 ? "ability was" : "abilities were"} imported.`),
            position: "bottom-right",
            type: "is-success",
            dismissible: true,
            pauseOnHover: true,
            duration: 3000,
        });
        if (isStillHere()) closeModal();
    } catch(error) {
        console.error("Error importing abilities.", error);
        // Without an answer it can also be the file: a browser cannot send one that was deleted after it was chosen
        const isReadable = Boolean(error.response) || (await canBeRead(sent));
        if (isStillHere()) importError.value = explain(error, sent.name, isReadable, Infinity);
        else showError(explain(error, sent.name, isReadable));
    }
    isImporting.value = false;
}

function closeModal() {
    file.value = null;
    importError.value = "";
    modals.value.abilities.showImport = false;
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.abilities.showImport }")
    .modal-background(@click="closeModal")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="import-abilities-title")
        header.modal-card-head
            p#import-abilities-title.modal-card-title Import Abilities
        .modal-card-body
            p.block Import the abilities of a YAML file. All of them are imported, or none if one of them is refused.
            .file.has-name.is-fullwidth
                label.file-label
                    input.file-input(type="file" accept=".yml,.yaml" @change="chooseFile")
                    span.file-cta
                        span.file-icon
                            font-awesome-icon(icon="fas fa-upload")
                        span.file-label Choose a file...
                    span.file-name(:title="file?.name") {{ file ? file.name : "No file selected." }}
            div(role="alert")
                .notification.is-danger.mt-3(v-if="importError") {{ importError }}
        footer.modal-card-foot.is-flex.is-justify-content-flex-end
            button.button(@click="closeModal") Close
            button.button.is-primary(:class="{ 'is-loading': isImporting }" :disabled="!file" @click="submitFile")
                span.icon
                    font-awesome-icon(icon="fas fa-save")
                span Import
</template>

<style scoped>
.notification {
    overflow-wrap: anywhere;
}
</style>
