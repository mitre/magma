<script setup>
import { computed, inject } from 'vue';
import { storeToRefs } from "pinia";

import CreateScheduleModal from "@/components/schedules/CreateScheduleModal.vue";
import DeleteScheduleModal from "@/components/schedules/DeleteScheduleModal.vue";
import { useScheduleStore } from "@/stores/schedulesStore";
import { useAgentStore } from "@/stores/agentStore";
import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import { useCoreStore } from "@/stores/coreStore";
import { readAll, useFreshLists } from "@/utils/freshLists";

const $api = inject("$api");

const coreDisplayStore = useCoreDisplayStore();
const scheduleStore = useScheduleStore();
const agentStore = useAgentStore();
const coreStore = useCoreStore();
const { schedules } = storeToRefs(scheduleStore);
const { modals } = storeToRefs(coreDisplayStore);

const scheduleCount = computed(() => Object.keys(schedules.value).length);

const handleClick = (id) => {
  modals.value.schedules.showCreate = true;
  scheduleStore.selectedScheduleID = id;
};

useFreshLists(() => readAll(scheduleStore.getSchedules($api), coreStore.getObfuscators($api), agentStore.getAgents($api)));
</script>

<template lang="pug">
//- Header
.content
  h2 Schedules
hr

//- Button row
.columns.mb-4
  .column.is-one-quarter.is-flex.buttons.mb-0
    button.button.is-primary.level-item(@click="modals.schedules.showCreate = true")
      span.icon
        font-awesome-icon(icon="fas fa-plus")
      span Create a schedule
  .column.is-half.is-flex.is-justify-content-center
    span.tag.is-medium.m-0
      span.has-text-success
      strong {{ scheduleCount }} schedule{{ scheduleCount === 0 || scheduleCount > 1 ? 's' : '' }}
.table-container
  table.table.is-striped.is-fullwidth.is-narrow
    thead
      tr
        th.is-one-third Task Name
        th Schedule
    tbody
      tr.pointer(v-pressable v-for="(schedule, id) in schedules" @click="handleClick(id)")
        td {{ schedule.task.name }}
        td {{ schedule.schedule }}

//- Modals
CreateScheduleModal
DeleteScheduleModal
</template>

<style scoped>
tr {
  cursor: pointer;
}

td.has-text-centered {
  width: 40px;
}
</style>
