<script setup>
import { computed, ref, inject, watch } from "vue";
import { storeToRefs } from "pinia";
import { toast } from "bulma-toast";
import { describeFailure, showError } from "@/utils/errorUtil";
import { useFreshLists } from "@/utils/freshLists";
import { NO_ADVERSARY, useOperationChoices } from "@/utils/operationChoices";
import { useOnce } from "@/utils/saving";

import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import { useScheduleStore } from "@/stores/schedulesStore";
import { useAdversaryStore } from "@/stores/adversaryStore";
import { useCoreStore } from "@/stores/coreStore";
import { useObjectiveStore } from "@/stores/objectiveStore";
import ObjectiveSummary from "@/components/objectives/ObjectiveSummary.vue";

import cron from "cron-validate";
import { useDialog } from "@/utils/dialog";
import { useCloseQuestion } from "@/utils/question";

const $api = inject("$api");
const { once, isSending } = useOnce();

const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);
const card = ref(null);
const isOpen = () => modals.value.schedules.showCreate;
const closeOrAsk = useCloseQuestion(card, isOpen, () => closeModal());
useDialog(card, isOpen, closeOrAsk);
const adversaryStore = useAdversaryStore();
const scheduleStore = useScheduleStore();
const coreStore = useCoreStore();
const objectiveStore = useObjectiveStore();
const { sources, adversaryId, sourceId, plannerId, group: selectedGroup, groups, adversary, source: selectedSource, chooseDefaults, readChoices, describeMissing } = useOperationChoices($api);
// A schedule has its own copy of the profile
const selectedAdversary = computed(() => (adversaryId.value ? adversary.value ?? scheduleStore.currentSchedule?.task.adversary : undefined));

let schedule = ref("");
let taskName = ref("");
let selectedObfuscator = ref({ name: "plain-text" });
let isAuto = ref(true);
let isDefParser = ref(true);
let isAutoClose = ref(false);
let isPause = ref(false);
let minJitter = ref(2);
let maxJitter = ref(8);
let visibility = ref(51);
let validation = ref({
  schedule: "",
  name: "",
});

watch(
  () => modals.value.schedules.showCreate,
  (newValue) => {
    if (newValue) {
      resetFields();
    }
  }
);
useFreshLists(readChoices, () => modals.value.schedules.showCreate);

function resetFields() {
  validation.value.schedule = "";
  validation.value.name = "";

  let currentSchedule = scheduleStore.currentSchedule;
  if (currentSchedule) {
    schedule.value = currentSchedule.schedule;
    taskName.value = currentSchedule.task.name;
    const { adversary_id } = currentSchedule.task.adversary;
    adversaryId.value = adversary_id === NO_ADVERSARY ? "" : adversary_id;
    sourceId.value = currentSchedule.task.source.id;
    selectedGroup.value = currentSchedule.task.group;
    plannerId.value = currentSchedule.task.planner.id;
    selectedObfuscator.value = { name: currentSchedule.task.obfuscator };
    isAuto.value = Boolean(currentSchedule.task.autonomous);
    isDefParser.value = currentSchedule.task.use_learning_parsers;
    isAutoClose.value = currentSchedule.task.auto_close;
    isPause.value = currentSchedule.task.state === "paused";
    minJitter.value = Number(currentSchedule.task.jitter.split("/")[0]);
    maxJitter.value = Number(currentSchedule.task.jitter.split("/")[1]);
    visibility.value = currentSchedule.task.visibility;
  } else {
    schedule.value = "";
    taskName.value = "";
    adversaryId.value = "";
    sourceId.value = "";
    selectedGroup.value = "";
    plannerId.value = "";
    chooseDefaults();
    selectedObfuscator.value = { name: "plain-text" };
    isAuto.value = true;
    isDefParser.value = true;
    isAutoClose.value = false;
    isPause.value = false;
    minJitter.value = 2;
    maxJitter.value = 8;
    visibility.value = 51;
  }
}

function closeModal() {
  modals.value.schedules.showCreate = false;
  scheduleStore.selectedScheduleID = "";
}

function createNewSchedule() {
  if (!schedule.value) {
    validation.value.schedule = "Schedule cannot be empty";
    return null;
  }

  if (!cron(schedule.value).isValid()) {
    validation.value.schedule = "Schedule cron expression is invalid";
    return null;
  }
  validation.value.schedule = "";

  if (!taskName.value) {
    validation.value.name = "Task Name cannot be empty";
    return null;
  }
  validation.value.name = "";

  // The server keeps what an old schedule has, see its fields below
  const missing = scheduleStore.currentSchedule ? "" : describeMissing();
  if (missing) {
    showError(missing);
    return null;
  }

  return {
    schedule: schedule.value,
    task: {
      name: taskName.value,
      autonomous: Number(isAuto.value),
      use_learning_parsers: isDefParser.value,
      auto_close: isAutoClose.value,
      jitter: `${minJitter.value}/${maxJitter.value}`,
      state: isPause.value ? "paused" : "running",
      visibility: visibility.value,
      obfuscator: selectedObfuscator.value.name,
      source: { id: sourceId.value },
      planner: { id: plannerId.value },
      adversary: { adversary_id: adversaryId.value || NO_ADVERSARY },
      group: selectedGroup.value,
    },
  };
}

async function createSchedule(newSchedule) {
  try {
    await scheduleStore.createSchedule($api, newSchedule);
    toast({
      message: document.createTextNode(`Schedule ${schedule.value} created`),
      type: "is-success",
      dismissible: true,
      pauseOnHover: true,
      duration: 2000,
      position: "bottom-right",
    });
    closeModal();
  } catch (error) {
    console.error("Error creating schedule", error);
    showError(describeFailure(error, "schedule", "created"));
  }
}

async function updateSchedule(newSchedule) {
  try {
    await scheduleStore.updateSchedule($api, newSchedule);
    toast({
      message: document.createTextNode(`Schedule ${schedule.value} updated`),
      type: "is-success",
      dismissible: true,
      pauseOnHover: true,
      duration: 2000,
      position: "bottom-right",
    });
    closeModal();
  } catch (error) {
    console.error("Error updating schedule", error);
    showError(describeFailure(error, "schedule", "updated"));
  }
}

async function callApi() {
  let newSchedule = createNewSchedule();
  if (!newSchedule) {
    return;
  }
  if (scheduleStore.currentSchedule) {
    await updateSchedule(newSchedule);
  } else {
    await createSchedule(newSchedule);
  }
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.schedules.showCreate }")
  .modal-background(@click="closeModal()")
  .modal-card.is-medium(ref="card" role="dialog" aria-modal="true" aria-labelledby="edit-schedule-title")
    header.modal-card-head
      p#edit-schedule-title.modal-card-title {{ scheduleStore.currentSchedule ? "Update" : "Create New" }} Schedule
    .modal-card-body
      .field.is-horizontal
        .field-label.is-normal
          label.label Schedule
        .field-body
          .control.is-flex-grow-1
            input.input(placeholder="* * * * *    <minute> <hour> <day-of-month> <month> <day-of-week>" v-model="schedule")
            p.help.has-text-danger(v-if="validation.schedule") {{ validation.schedule }}
      .field.is-horizontal
        .field-label.is-normal
          label.label Task Name
        .field-body
          .control.is-flex-grow-1
            input.input(placeholder="Operation Name" v-model="taskName" :disabled="scheduleStore.currentSchedule")
            p.help.has-text-danger(v-if="validation.name") {{ validation.name }}
      .field.is-horizontal
        .field-label.is-normal
          label.label Adversary
        .field-body
          .control
            .select
              select(v-model="adversaryId" :disabled="scheduleStore.currentSchedule")
                option(selected value="") No Adversary (manual)
                option(v-for="adversary in adversaryStore.adversaries" :key="adversary.adversary_id" :value="adversary.adversary_id") {{ `${adversary.name}` }}
      .field.is-horizontal(v-if="objectiveStore.objectives.length")
        .field-label
          label.label Objective
        .field-body
          ObjectiveSummary(:objectiveId="selectedAdversary?.objective" :source="selectedSource || null")
      .field.is-horizontal
        .field-label.is-normal
          label.label Fact Source
        .field-body
          .control
            .select
              select(v-model="sourceId" :disabled="scheduleStore.currentSchedule")
                option(disabled selected value="") Choose a Fact Source
                option(v-for="source in sources" :key="source.id" :value="source.id") {{ `${source.name}` }}
      .field.is-horizontal
        .field-label.is-normal
          label.label Group
        .field-body.choices
          button.button(:class="{ 'is-primary': selectedGroup === '' }" @click="selectedGroup = ''") All groups
          button.button.is-value(v-for="group in groups" :key="group" :class="{ 'is-primary': selectedGroup === group }", @click="selectedGroup = group") {{`${group}`}}
      .field.is-horizontal
        .field-label.is-normal
          label.label Planner
        .field-body
          .control
            .select
              select(v-model="plannerId" :disabled="scheduleStore.currentSchedule")
                option(v-for="planner in coreStore.planners" :key="planner.id" :value="planner.id") {{ `${planner.name}` }}
      .field.is-horizontal
        .field-label
          label.label Obfuscators
        .field-body
          .field.choices
            button.button.is-value(v-for="obf in coreStore.obfuscators" :key="obf.id" :value="obf" :class="{ 'is-primary': selectedObfuscator.name === obf.name }" @click="selectedObfuscator = obf") {{ `${obf.name}` }}
      .field.is-horizontal
        .field-label
          label.label Autonomous
        .field-body
          .field.is-grouped
            input.is-checkradio(type="radio" id="auto" :checked="isAuto" @click="isAuto = true")
            label.label.ml-3.mt-1(for="auto") Run autonomously
            input.is-checkradio.ml-3(type="radio" id="manual" :checked="!isAuto" @click="isAuto = false")
            label.label.ml-3.mt-1(for="manual") Require manual approval
      .field.is-horizontal
        .field-label
          label.label Parser
        .field-body
          .field.is-grouped
            input.is-checkradio(type="radio" id="defaultparser" :checked="isDefParser" @click="isDefParser = true" :disabled="scheduleStore.currentSchedule")
            label.label.ml-3.mt-1(for="defaultparser") Use Default Parser
            input.is-checkradio.ml-3(type="radio" id="nondefaultparser" :checked="!isDefParser" @click="isDefParser = false" :disabled="scheduleStore.currentSchedule")
            label.label.ml-3.mt-1(for="nondefaultparser") Don't use default learning parsers
      .field.is-horizontal
        .field-label
          label.label Auto Close
        .field-body.is-grouped
          input.is-checkradio(type="radio" id="keepopen" :checked="!isAutoClose" @click="isAutoClose = false" :disabled="scheduleStore.currentSchedule")
          label.label.ml-3.mt-1(for="keepopen") Keep open forever
          input.is-checkradio.ml-3(type="radio" id="autoclose" :checked="isAutoClose" @click="isAutoClose = true" :disabled="scheduleStore.currentSchedule")
          label.label.ml-3.mt-1(for="autoclose") Auto close operation
      .field.is-horizontal
        .field-label
          label.label Run State
        .field-body.is-grouped
          input.is-checkradio(type="radio" id="runimmediately" :checked="!isPause" @click="isPause = false")
          label.label.ml-3.mt-1(for="runimmediately") Run immediately
          input.is-checkradio.ml-3(type="radio" id="pausestart" :checked="isPause" @click="isPause = true")
          label.label.ml-3.mt-1(for="pausestart") Pause on start
      .field.is-horizontal
        .field-label
          label.label Jitter (sec/sec)
        .field-body.is-align-items-center
          input.input.is-small(v-model="minJitter" :disabled="scheduleStore.currentSchedule")
          span.mx-2 /
          input.input.is-small(v-model="maxJitter" :disabled="scheduleStore.currentSchedule")

    footer.modal-card-foot.is-justify-content-space-between
      div(v-if="!scheduleStore.currentSchedule")
      button.button.is-danger(@click="modals.schedules.showDelete = true" v-if="scheduleStore.currentSchedule") Delete
      div
        button.button(@click="closeModal()") Cancel
        button.button.is-primary(:class="{ 'is-loading': isSending() }" @click="once(callApi)")
          span(v-if="scheduleStore.currentSchedule") Update
          span(v-else) Create
</template>

<style scoped>
/* Beside each other, and on the next line when there is no more room */
.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.field-label label {
  font-size: var(--size-letter-table);
}
</style>
