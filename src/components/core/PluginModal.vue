<script setup>
import { computed, inject, nextTick, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import { useCoreStore } from "@/stores/coreStore";
import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import { useDialog } from "@/utils/dialog";
import { PLUGIN_STATES, explainAnswer, explainError, explainPluginState, getPluginActions, needsSomeoneAtServer, pluginPath } from "@/utils/pluginUtil";

const $api = inject("$api");
const route = useRoute();
const router = useRouter();

const coreStore = useCoreStore();
const coreDisplayStore = useCoreDisplayStore();
const { availablePlugins, enabledPlugins } = storeToRefs(coreStore);
const { modals, openTabs } = storeToRefs(coreDisplayStore);

const question = ref(null);
const result = ref(null);
const isChanging = ref(false);
const isLoading = ref(false);
const isBusy = computed(() => isChanging.value || isLoading.value);
const isListOld = ref(false);
let loading;
// Plugins whose page closes as soon as a list shows them as off
const turnedOff = new Set();
// By plugin: the state after its last change, and the reasons Caldera gave for it
const lastChanges = ref({});

const plugins = computed(() =>
  availablePlugins.value.map((plugin) => {
    const { state, reasons } = lastChanges.value[plugin.name] ?? {};
    return { ...plugin, actions: getPluginActions(plugin), why: explainPluginState(plugin, state === plugin.state ? reasons : []) };
  })
);

watch(
  () => modals.value.core.showPluginPopup,
  async (isShown) => {
    if (!isShown) return;
    question.value = null;
    result.value = null;
    if (!(await loadPlugins())) return;

    const { selectedPlugin } = modals.value.core;
    const plugin = plugins.value.find(({ name, enabled }) => name === selectedPlugin && !enabled);
    const action = plugin?.actions.find(({ wanted }) => wanted);
    if (action) question.value = { name: plugin.name, action };
  }
);

// Stays open until the answer is there, so nobody misses that a change failed
function close() {
  if (isChanging.value) return;
  modals.value.core.showPluginPopup = false;
}

const card = ref(null);
const title = ref(null);
useDialog(card, () => modals.value.core.showPluginPopup, close, title);
// The button that was pressed is gone then, and the keyboard with it
watch(question, async () => {
  if (!modals.value.core.showPluginPopup) return;
  await nextTick();
  title.value.focus();
});

/**
 * The menu follows this list. The buttons stay locked until it is there.
 * @returns {Promise<boolean>} false when a newer list was asked for in the meantime. Only the newest one counts.
 */
async function loadPlugins() {
  loading?.abort();
  loading = new AbortController();
  const { signal } = loading;
  isLoading.value = true;
  try {
    await coreStore.getAvailablePlugins($api, { timeout: 10000, signal });
    if (signal.aborted) return false;
    isListOld.value = false;
    [...turnedOff].filter((name) => !enabledPlugins.value.includes(name)).forEach(leavePage);
    // Somebody else has changed it since, so the reasons are no longer true
    for (const { name, state } of availablePlugins.value) {
      if (lastChanges.value[name]?.state !== state) delete lastChanges.value[name];
    }
  } catch (error) {
    if (signal.aborted) return false;
    console.error("Error getting plugins", error);
    isListOld.value = true;
  }
  isLoading.value = false;
  return true;
}

async function change() {
  const { name, action } = question.value;
  isChanging.value = true;
  try {
    const answer = action.reload
      ? await coreStore.reloadPlugin($api, name)
      : await coreStore.switchPlugin($api, name, action.wanted);
    result.value = explainAnswer(answer, name, action);
    lastChanges.value[name] = { state: answer?.state, reasons: answer?.reasons };
    if (answer?.enabled) turnedOff.delete(name);
    else turnedOff.add(name);
  } catch (error) {
    console.error(`Error changing ${name}`, error);
    result.value = { name, ...explainError(error, name, action) };
    if (error.response?.status === 500) lastChanges.value[name] = { state: error.response.data?.details?.state, reasons: result.value.reasons };
    if (!action.wanted || error.response?.status === 500) turnedOff.add(name);
    // A reload may still run. Then the plugin is off only for a moment and its page stays.
    else if (result.value.isOpen) turnedOff.delete(name);
  }
  isChanging.value = false;
  question.value = null;
  await loadPlugins();
}

async function checkAgain() {
  await loadPlugins();
  if (isListOld.value || !result.value?.isOpen) return;
  const { name } = result.value;
  const state = enabledPlugins.value.includes(name) ? "on" : "off";
  result.value.text = `Caldera answers again: "${name}" is ${state} now. A change that takes long may still finish.`;
}

function leavePage(name) {
  turnedOff.delete(name);
  const path = pluginPath(name);
  const tab = openTabs.value.findIndex((openTab) => openTab.path === path);
  if (tab !== -1) coreDisplayStore.removeTab(tab);
  if (route.params.pluginName === name) router.push("/");
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.core.showPluginPopup }")
    .modal-background(@click="close()")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="plugin-window-title")
        header.modal-card-head
            p.modal-card-title#plugin-window-title(ref="title" tabindex="-1") Manage plugins
        .modal-card-body(:aria-busy="isBusy")
            template(v-if="question")
                p {{ question.action.question }}
                p.mt-3(v-if="isBusy" role="status") Waiting for Caldera. This can take a minute. Agents and other pages may have to wait too.
            template(v-else)
                .notification(v-if="result" :class="result.type" role="alert")
                    p {{ result.text }}
                    ul.reasons(v-if="result.reasons?.length")
                        li(v-for="reason in result.reasons") {{ reason }}
                    button.button.is-small.mt-3(v-if="result.isOpen" :disabled="isBusy" @click="checkAgain()") Check again
                .notification.is-warning(v-if="isListOld" role="alert")
                    p The list could not be loaded, so it may be out of date.
                    button.button.is-small.mt-3(v-if="!result?.isOpen" :disabled="isBusy" @click="checkAgain()") Check again
                table.table.is-fullwidth
                    thead
                        tr
                            th Plugin
                            th State
                            th Change
                    tbody
                        tr(v-for="plugin in plugins" :key="plugin.name")
                            td
                                p.has-text-weight-bold {{ plugin.name }}
                                p.is-size-7 {{ plugin.description }}
                            td
                                span.tag(:class="PLUGIN_STATES[plugin.state]?.type") {{ PLUGIN_STATES[plugin.state]?.label ?? plugin.state }}
                                template(v-if="plugin.why")
                                    p.is-size-7 {{ plugin.why.text }}
                                    ul.reasons.is-size-7(v-if="plugin.why.reasons.length")
                                        li(v-for="reason in plugin.why.reasons") {{ reason }}
                                p.is-size-7(v-if="plugin.state === 'needs_restart' || plugin.enabled !== plugin.enabled_next_start")
                                    | {{ plugin.enabled ? "On" : "Off" }} now, {{ plugin.enabled_next_start ? "on" : "off" }} after the next start
                            td
                                .buttons
                                    button.button.is-small(
                                        v-for="action in plugin.actions"
                                        :key="action.label"
                                        :aria-label="`${action.label}: ${plugin.name}`"
                                        :disabled="isBusy"
                                        @click="question = { name: plugin.name, action }"
                                    ) {{ action.label }}
                                p.is-size-7(v-if="needsSomeoneAtServer(plugin)")
                                    | Its start may install software, so it can only be turned on at the server: stop Caldera, add it to "plugins" in the settings file, then start Caldera.
                                p.is-size-7(v-else-if="!plugin.actions.length") Always on
        footer.modal-card-foot.is-flex.is-justify-content-flex-end
            template(v-if="question")
                button.button(:disabled="isBusy" @click="question = null") Cancel
                button.button.is-primary(:class="{ 'is-loading': isBusy }" :disabled="isBusy" @click="change()") {{ question.action.label }}
            button.button(v-else @click="close()") Close
</template>

<style scoped>
.modal-card {
  width: min(800px, calc(100vw - 40px));
}

.reasons {
  list-style: disc;
  margin: 0.5em 0 0 1.5em;
}
</style>
