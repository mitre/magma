<script setup>
import AgentChartStatus from "@/components/agents/AgentChartStatus.vue";
import OperationChartStatus from "@/components/operations/OperationChartStatus.vue";
import AbilityChartStatus from "@/components/abilities/AbilityChartStatus.vue";
import AdversaryChartStatus from "@/components/adversaries/AdversaryChartStatus.vue";
import CodeEditor from "@/components/core/CodeEditor.vue";
import { useCoreStore } from "@/stores/coreStore";
import { storeToRefs } from "pinia";
import { inject } from "vue";
import { useFreshLists } from "@/utils/freshLists";

const coreStore = useCoreStore();
const $api = inject("$api");
useFreshLists(() => coreStore.getMainConfig($api));
</script>

<template lang="pug">
.columns
  .column.is-3
    .box.is-flex.is-flex-direction-column
      AgentChartStatus.is-flex-grow-1
      router-link.button.is-primary.is-fullwidth(to="/agents") 
        span Manage Agents
        span.icon
          font-awesome-icon(icon="fas fa-arrow-right")
  .column.is-3
    .box.is-flex.is-flex-direction-column
      OperationChartStatus.is-flex-grow-1
      router-link.button.is-primary.is-fullwidth(to="/operations")
        span Manage Operations
        span.icon
          font-awesome-icon(icon="fas fa-arrow-right")
  .column.is-3
    .box.is-flex.is-flex-direction-column
      AbilityChartStatus.is-flex-grow-1
      router-link.button.is-primary.is-fullwidth(to="/abilities")
        span Manage Abilities
        span.icon
          font-awesome-icon(icon="fas fa-arrow-right")
  .column.is-3
    .box.is-flex.is-flex-direction-column
      AdversaryChartStatus.is-flex-grow-1
      router-link.button.is-primary.is-fullwidth(to="/adversaries")
        span Manage Adversaries
        span.icon
          font-awesome-icon(icon="fas fa-arrow-right")
.columns
  .column.wide
    .box.server
      p.has-text-centered.has-text-weight-bold Server
      p.sentence Your Caldera instance is running at
      b {{ coreStore.mainConfig["app.contact.http"] }}


</template>

<style scoped>
/* A chart gives way to its button and fills the rest */
.box {
  height: var(--size-chart);
  padding: 1rem 0.8rem;
}
/* The longest words and their arrow stand beside each other in the smallest window */
.box > .button {
  font-size: var(--size-letter-small);
}
/* A quarter of the page, or more when the address needs it */
.column.wide {
  flex: none;
  max-width: 100%;
  min-width: 25%;
}
.server b {
  display: block;
}
/* Takes the width that is there and asks for none */
.sentence {
  min-width: 100%;
  width: 0;
}
/* The address of a server can be long */
.box.server {
  height: auto;
  min-height: var(--size-chart);
  overflow-wrap: anywhere;
}
</style>
