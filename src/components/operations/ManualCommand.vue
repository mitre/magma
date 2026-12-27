<script setup>
import { computed, reactive, inject, ref } from "vue";
import { storeToRefs } from "pinia";
import { toast } from "bulma-toast";

import CodeEditor from "@/components/core/CodeEditor.vue";
import { useOperationStore } from "@/stores/operationStore";
import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import { describeError, isRefused } from "@/utils/errorUtil";

const operationStore = useOperationStore();
const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);

const $api = inject("$api");

const manualCommand = reactive({
  agent: null,
  executor: {
    name: "",
    command: "",
    platform: "",
  },
  paw: operationStore.currentOperation.host_group[0]?.paw,
});
const isSending = ref(false);
const error = ref("");

// None when the chosen agent has left. The user chooses another one, so that no command runs on an unexpected computer.
const chosenAgent = computed(() => operationStore.currentOperation.host_group.find(({ paw }) => paw === manualCommand.paw));

function getExecutors(agent) {
  if (!agent) return [];
  if (!manualCommand.executor.name || !agent.executors.includes(manualCommand.executor.name)) {
    manualCommand.executor.name = agent.executors[0];
  }
  return agent.executors;
}

async function addManualCommand() {
  if (manualCommand.executor.command.length <= 0) {
    toast({
      message: "Please enter a command",
      type: "is-danger",
      dismissible: true,
      pauseOnHover: true,
      duration: 2000,
      position: "bottom-right",
    });
    return;
  }
  manualCommand.agent = chosenAgent.value;
  manualCommand.executor.platform = manualCommand.agent.platform;
  if (operationStore.currentOperation.state === "paused") {
    toast({
      message: "Operation is paused",
      type: "is-danger",
      dismissible: true,
      pauseOnHover: true,
      duration: 2000,
      position: "bottom-right",
    });
    modals.value.operations.showAddManualCommand = false;
    return;
  }
  isSending.value = true;
  error.value = "";
  try {
    await operationStore.addManualCommand($api, manualCommand);
    modals.value.operations.showAddManualCommand = false;
  } catch (reason) {
    // The row stays open with the command in it
    console.error("Error adding manual command", reason);
    const result = isRefused(reason)
      ? "The command was not added."
      : "It is not known whether the command was added. Look at the list of steps before you try again.";
    error.value = `${result} ${describeError(reason)}`;
  }
  isSending.value = false;
}
</script>

<template lang="pug">
tr(id="manual-input-command")
    td New Manual Command
    td(colspan="3")
        .control
            .select.is-fullwidth
                select(v-model="manualCommand.paw")
                    option(v-if="!chosenAgent" disabled :value="manualCommand.paw") {{ operationStore.currentOperation.host_group.length ? "Choose an agent" : "This operation has no agent" }}
                    option(v-for="(agent, idx) in operationStore.currentOperation.host_group" :key="agent.paw" :value="agent.paw") {{ `${agent.display_name} - ${agent.paw}` }}
    td
        .control
            .select.is-fullwidth
                select(v-model="manualCommand.executor.name")
                    option(v-for="(executor) in getExecutors(chosenAgent)" :key="executor" :value="executor") {{`${executor}`}}
    td(colspan="3")
        CodeEditor(v-model="manualCommand.executor.command" language="bash" line-numbers)
        div(role="alert")
            .notification.is-danger.mt-2(v-if="error") {{ error }}
    td(colspan="2")
        .is-flex.is-flex-direction-column.is-justify-content-center
            button.button.is-primary(@click="addManualCommand()" :disabled="isSending || !chosenAgent || !manualCommand.executor.command || !manualCommand.executor.name") Add Command 
            button.button.mt-2(@click="modals.operations.showAddManualCommand = false") Cancel 
</template>

<style scoped>
/* In the smallest window the table has no room to spare: the words of a button go on two lines, as in the rows above */
.button {
    height: auto;
    padding-left: 0.5em;
    padding-right: 0.5em;
    white-space: normal;
}
.select select:not([multiple]) {
    padding-left: 0.5em;
    padding-right: 2em;
}
/* psh, proc */
td:nth-child(3) {
    min-width: 5em;
    padding-left: 0.25em;
    padding-right: 0.25em;
}
</style>
