<script setup>
import { storeToRefs } from "pinia";
import { ref, inject, watch } from "vue";
import { toast } from "bulma-toast";
import { useCoreStore } from "../stores/coreStore";
import { keepTyped, useFreshLists } from "@/utils/freshLists";

const coreStore = useCoreStore();
const { mainConfig } = storeToRefs(coreStore);

const $api = inject("$api");

const settings = ref({});
// As the server has sent them last
let received = {};

watch(mainConfig, () => {
    const { plugins, ...config } = JSON.parse(JSON.stringify(mainConfig.value));
    settings.value = keepTyped(settings.value, received, config);
    received = config;
});

useFreshLists(() => coreStore.getMainConfig($api));

// A list is another object each time, so its text is compared
function isAsSaved(setting) {
    return JSON.stringify(settings.value[setting]) === JSON.stringify(mainConfig.value[setting]);
}

async function updateSetting(setting) {
    try {
        const value = settings.value[setting];
        await coreStore.updateMainConfigSetting($api, setting, value);
        received[setting] = value;
    } catch(error) {
        // What was typed stays, so that it can be put right. "Reset" brings the old value back
        const reason = error.response?.data?.error || error.message;
        toast({
            message: document.createTextNode(`Could not update ${setting}: ${reason}`),
            type: "is-danger",
            dismissible: true,
            pauseOnHover: true,
            duration: 5000,
            position: "bottom-right",
        });
    }
}
</script>

<template lang="pug">
.content
    h2 Settings
    p If a setting cannot be updated here, change it in the configuration file while the server is stopped.
hr

.is-flex.is-justify-content-center
    .table-container
        table
            tbody
                tr(v-for="setting in Object.keys(settings)")
                    td.has-text-right.pt-3
                        span {{ setting }}
                    td
                        .field.has-addons
                            .control.value
                                input.input(v-model="settings[setting]")
                            .control
                                button.button(@click="settings[setting] = mainConfig[setting]" v-tooltip="'Reset'" :disabled="isAsSaved(setting)")
                                    span.icon 
                                        font-awesome-icon(icon="fas fa-undo")
                            .control
                                button.button.is-primary(@click="updateSetting(setting)" :disabled="isAsSaved(setting)") Update
</template>

<style scoped>
table {
    background-color: hsl(0deg, 0%, 14%);
    border-radius: 8px;
}

/* A name beside its field and the two buttons, also in the smallest window */
td {
    max-width: calc(var(--size-field) + 8rem);
    padding: 0.6rem 1rem;
}
td:last-child {
    max-width: none;
}
.value {
    width: var(--size-field);
}
</style>
