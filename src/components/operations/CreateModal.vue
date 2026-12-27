<script setup>
import { ref, inject, watch } from "vue";
import { storeToRefs } from "pinia";
import { toast } from 'bulma-toast';
import { validateInput } from "@/utils/sanitize";

import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import { useOperationStore } from '@/stores/operationStore';
import { useAdversaryStore } from "@/stores/adversaryStore";
import { useCoreStore } from "@/stores/coreStore";
import { useObjectiveStore } from "@/stores/objectiveStore";
import ObjectiveSummary from "@/components/objectives/ObjectiveSummary.vue";
import { describeFailure } from "@/utils/errorUtil";
import { useFreshLists } from "@/utils/freshLists";
import { NO_ADVERSARY, useOperationChoices } from "@/utils/operationChoices";
import { useOnce } from "@/utils/saving";
import { useDialog } from "@/utils/dialog";

const $api = inject("$api");
const { once, isSending } = useOnce();

const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);
const card = ref(null);
useDialog(card, () => modals.value.operations.showCreate, () => { modals.value.operations.showCreate = false; });
const adversaryStore = useAdversaryStore();
const operationStore = useOperationStore();
const coreStore = useCoreStore();
const objectiveStore = useObjectiveStore();
const { sources, adversaryId, sourceId, plannerId, group: selectedGroup, groups, adversary: selectedAdversary, source: selectedSource, readChoices, describeMissing } = useOperationChoices($api);

const props = defineProps({
    selectInterval: {
        type: Function,
    },
});

let operationName = ref("");
let selectedObfuscator = ref({ name: "plain-text" });
let isAuto = ref(true);
let isDefParser = ref(true);
let isAutoClose = ref(false);
let isPause = ref(false);
let minJitter = ref(2);
let maxJitter = ref(8);
let visibility = ref(51);
let validation = ref({
    name: "",
});
let createError = ref("");

watch(() => modals.value.operations.showCreate, () => createError.value = "");

useFreshLists(readChoices, () => modals.value.operations.showCreate);

async function createOperation() {
    if (!validateInput(operationName.value, "string")) {
        validation.value.name = "Name cannot be empty or invalid";
        return;
    }
    validation.value.name = "";
    createError.value = describeMissing();
    if (createError.value) return;
    const newOperation = {
        name: operationName.value,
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
    };
    try {
        await operationStore.createOperation($api, newOperation);
        props.selectInterval();
        toast({
            message: document.createTextNode(`Operation ${operationName.value} created`),
            type: 'is-success',
            dismissible: true,
            pauseOnHover: true,
            duration: 2000,
            position: "bottom-right",
        });
        modals.value.operations.showCreate = false;
    } catch(error) {
        // The window stays open, for example to choose another planner
        console.error("Error creating operation", error);
        createError.value = describeFailure(error, "operation", "created");
    }
}

</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.operations.showCreate }")
    .modal-background(@click="modals.operations.showCreate = false")
    .modal-card.is-medium(ref="card" role="dialog" aria-modal="true" aria-labelledby="new-operation-title")
        header.modal-card-head 
            p#new-operation-title.modal-card-title Start New Operation
        .modal-card-body
            .field.is-horizontal
                .field-label.is-normal 
                    label.label Operation Name
                .field-body 
                    .control.is-flex-grow-1
                        input.input(placeholder="Operation Name" v-model="operationName")
                        p.help.has-text-danger(v-if="validation.name") {{ validation.name }}
            .field.is-horizontal
                .field-label.is-normal 
                    label.label Adversary
                .field-body
                    .control
                        .select
                            select(v-model="adversaryId")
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
                            select(v-model="sourceId")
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
                            select(v-model="plannerId")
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
                        input.is-checkradio(type="radio" id="defaultparser" :checked="isDefParser" @click="isDefParser = true")
                        label.label.ml-3.mt-1(for="defaultparser") Use Default Parser
                        input.is-checkradio.ml-3(type="radio" id="nondefaultparser" :checked="!isDefParser" @click="isDefParser = false")
                        label.label.ml-3.mt-1(for="nondefaultparser") Don't use default learning parsers
            .field.is-horizontal
                .field-label 
                    label.label Auto Close
                .field-body.is-grouped
                    input.is-checkradio(type="radio" id="keepopen" :checked="!isAutoClose" @click="isAutoClose = false")
                    label.label.ml-3.mt-1(for="keepopen") Keep open forever
                    input.is-checkradio.ml-3(type="radio" id="autoclose" :checked="isAutoClose" @click="isAutoClose = true")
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
                    input.input.is-small(v-model="minJitter")
                    span.mx-2 /
                    input.input.is-small(v-model="maxJitter")
        div(role="alert")
            .notification.is-danger.is-radiusless(v-if="createError") {{ createError }}
        footer.modal-card-foot.is-justify-content-right
            button.button(@click="modals.operations.showCreate = false") Cancel
            button.button.is-primary(:class="{ 'is-loading': isSending() }" @click="once(createOperation)") Start 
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
