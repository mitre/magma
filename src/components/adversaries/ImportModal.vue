<script setup>
import { computed, ref, inject } from "vue";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
import { storeToRefs } from "pinia";
import { useAdversaryStore } from "../../stores/adversaryStore";
import { useDialog } from "@/utils/dialog";
import { describeError } from "@/utils/errorUtil";
import { useFreshLists } from "@/utils/freshLists";
import { importProfile } from "@/utils/profileSteps";

const $api = inject("$api");

const adversaryStore = useAdversaryStore();
const { adversaries } = storeToRefs(adversaryStore);
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);

const card = ref(null);
useDialog(card, () => modals.value.adversaries.showImport, close);
useFreshLists(() => adversaryStore.getAdversaries($api), () => modals.value.adversaries.showImport);

let fileName = ref("");
let profile = ref(null);
let importError = ref("");
let isImporting = ref(false);

const existingAdversary = computed(() => (
    adversaries.value.find((adversary) => adversary.adversary_id === profile.value?.adversary_id)
));

function uploadImportFile(event) {
    let el = event.target;
    if (!el.files || !el.files.length) return;
    fileName.value = el.files[0].name;
    profile.value = null;
    importError.value = "";
    const reader = new FileReader();
    reader.onload = (event) => {
        try {
            profile.value = importProfile(event.target.result);
        } catch(error) {
            importError.value = error.message;
        }
    };
    reader.onerror = () => importError.value = "The file cannot be read.";
    reader.readAsText(el.files[0]);
    // Choosing the same file again must read it again
    el.value = "";
}

async function importAdversary() {
    if (isImporting.value) return;
    isImporting.value = true;
    const { adversary_id, ...copy } = profile.value;
    importError.value = "";
    try {
        await adversaryStore.createAdversary($api, existingAdversary.value ? { ...copy, name: `${copy.name} (copy)` } : profile.value);
        close();
    } catch(error) {
        console.error("Error importing adversary", error);
        importError.value = `The profile was not imported. ${describeError(error)}`;
    }
    isImporting.value = false;
}

function close() {
    fileName.value = "";
    profile.value = null;
    importError.value = "";
    modals.value.adversaries.showImport = false;
}
</script>
    
<template lang="pug">
.modal(:class="{ 'is-active': modals.adversaries.showImport }")
    .modal-background(@click="close()")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="import-adversary-title")
        header.modal-card-head 
            p#import-adversary-title.modal-card-title Import Adversary
        .modal-card-body 
            p.block Import an adversary in YAML format. Export any existing adversary to see the required format.
            .file.has-name.is-fullwidth
                label.file-label
                    input.file-input(accept=".yml,.yaml" type="file" @change="uploadImportFile")
                    span.file-cta
                        span.file-icon 
                            font-awesome-icon(icon="fas fa-upload")
                        span.file-label Choose a file...
                    span.file-name(:title="fileName") {{ fileName }}
            p.mt-3(role="status")
                template(v-if="profile") {{ profile.name }}: {{ profile.atomic_ordering.length }} entries.
                template(v-if="existingAdversary") &#32;This server already has this profile, as "{{ existingAdversary.name }}". The import adds a copy.
            div(role="alert")
                .notification.is-danger.mt-3(v-if="importError") {{ importError }}
        footer.modal-card-foot.is-flex.is-justify-content-flex-end 
            button.button(@click="close()") Close
            button.button.is-primary(@click="importAdversary()" :disabled="!profile" :class="{ 'is-loading': isImporting }")
                span.icon 
                    font-awesome-icon(icon="fas fa-save") 
                span {{ existingAdversary ? "Import as a copy" : "Import" }}
</template>
