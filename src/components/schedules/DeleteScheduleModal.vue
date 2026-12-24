<script setup>
import { inject, ref } from "vue";
import { storeToRefs } from "pinia";
import { useOnce } from "@/utils/saving";

import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import { useScheduleStore } from "@/stores/schedulesStore";
import { useDialog } from "@/utils/dialog";

const $api = inject("$api");
const { changeOnce, isSending } = useOnce();

const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);
const scheduleStore = useScheduleStore();

const card = ref(null);
useDialog(card, () => modals.value.schedules.showDelete, () => { modals.value.schedules.showDelete = false; });

async function deleteSchedule() {
  if (!(await changeOnce("schedule", "deleted", () => scheduleStore.deleteSchedule($api, scheduleStore.selectedScheduleID)))) return;
  modals.value.schedules.showDelete = false;
  modals.value.schedules.showCreate = false;
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.schedules.showDelete }")
    .modal-background(@click="modals.schedules.showDelete = false")
    .modal-card(ref="card" role="dialog" aria-modal="true" aria-labelledby="delete-schedule-title")
        header.modal-card-head
            p#delete-schedule-title.modal-card-title Delete Schedule?
        .modal-card-body(v-if="scheduleStore.currentSchedule")
            p Are you sure you want to delete the schedule "{{ scheduleStore.currentSchedule.id }}"? This cannot be undone.
        footer.modal-card-foot.has-text-right
            button.button(@click="modals.schedules.showDelete = false") Cancel
            button.button.is-danger(:class="{ 'is-loading': isSending() }" @click="deleteSchedule()")
                span.icon
                    font-awesome-icon(icon="fa-trash")
                span Delete

</template>

<style scoped>
.modal-card-foot {
  display: block;
}
</style>
