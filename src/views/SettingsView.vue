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

function isSettingChanged(setting) {
    return settings.value[setting] === mainConfig.value[setting];
}

async function updateSetting(setting) {
    try {
        const value = settings.value[setting];
        await coreStore.updateMainConfigSetting($api, setting, value);
        received[setting] = value;
    } catch(error) {
        settings.value[setting] = mainConfig.value[setting];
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
    table
        tbody
            tr(v-for="setting in Object.keys(settings)")
                td.has-text-right.pt-3
                    span {{ setting }}
                td
                    .field.has-addons
                        .control
                            input.input(v-model="settings[setting]")
                        .control
                            button.button(@click="settings[setting] = mainConfig[setting]" v-tooltip="'Reset'" :disabled="isSettingChanged(setting)")
                                span.icon 
                                    font-awesome-icon(icon="fas fa-undo")
                        .control
                            button.button.is-primary(@click="updateSetting(setting)" :disabled="isSettingChanged(setting)") Update
</template>

<style scoped>
table {
    background-color: hsl(0deg, 0%, 14%);
    border-radius: 8px;
}

td {
    padding: 10px 25px;
}
</style>
