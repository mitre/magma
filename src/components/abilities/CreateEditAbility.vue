<script setup>
import { inject, ref, reactive, watch } from "vue";
import { storeToRefs } from "pinia";

import { useAbilityStore } from "@/stores/abilityStore";
import { getSystemName } from "@/utils/abilityUtil";
import { describeError, isRefused } from "@/utils/errorUtil";
import CodeEditor from "@/components/core/CodeEditor.vue";
import AutoSuggest from "@/components/core/AutoSuggest.vue";
import { readAll, useFreshLists } from "@/utils/freshLists";
import { useOnce } from "@/utils/saving";
import { useDialog } from "@/utils/dialog";
import { useCloseQuestion } from "@/utils/question";

const props = defineProps({
  ability: Object,
  active: Boolean,
  creating: Boolean,
});
const emit = defineEmits(["close"]);
const card = ref(null);
const isOpen = () => props.active;
const closeOrAsk = useCloseQuestion(card, isOpen, () => emit("close"));
useDialog(card, isOpen, closeOrAsk);

const $api = inject("$api");
const { changeOnce } = useOnce();

const abilityStore = useAbilityStore();
const { tactics, techniqueIds, techniqueNames, platforms, payloads } =
  storeToRefs(abilityStore);

// The boxes of a new ability, as the server would save them
const BOXES = { singleton: false, repeatable: false, delete_payload: true };
let abilityToEdit = ref({ ...BOXES });
let validation = reactive({
  name: "",
  tactic: "",
  techniqueId: "",
  techniqueName: "",
  executors: "",
});
const isSaving = ref(false);
const saveError = ref("");

useFreshLists(() => readAll(abilityStore.getAbilities($api), abilityStore.getPayloads($api)), () => props.active);

// Also when the window opens again: what was changed and not saved is gone
watch(
  () => [props.ability, props.active],
  () => {
    setAbilityToEdit();
  }
);

function setAbilityToEdit() {
  abilityToEdit.value = { ...BOXES, ...JSON.parse(JSON.stringify(props.ability)) };
  if (!abilityToEdit.value.requirements) {
    abilityToEdit.value.requirements = [];
  }
  Object.keys(validation).forEach((k) => (validation[k] = ""));
  saveError.value = "";
  isSaving.value = false;
}

function addExecutor() {
  const platform = platforms.value.darwin ? "darwin" : Object.keys(platforms.value)[0] ?? "";
  const baseExecutor = {
    cleanup: [],
    timeout: 60,
    platform,
    name: platforms.value[platform]?.[0] ?? "",
    payloads: [],
    parsers: [],
  };
  if (!abilityToEdit.value.executors) {
    abilityToEdit.value.executors = [baseExecutor];
  } else {
    abilityToEdit.value.executors.push(baseExecutor);
  }
}

async function validateAndSave() {
  validation.name = abilityToEdit.value.name ? "" : "Name cannot be empty";
  validation.tactic = abilityToEdit.value.tactic
    ? ""
    : "Tactic cannot be empty";
  validation.techniqueId = abilityToEdit.value.technique_id
    ? ""
    : "Technique ID cannot be empty";
  validation.techniqueName = abilityToEdit.value.technique_name
    ? ""
    : "Technique Name cannot be empty";
  validation.executors =
    abilityToEdit.value.executors &&
    abilityToEdit.value.executors.every(
      (executor) =>
        executor.platform &&
        executor.name &&
        // The server can make the command from the code
        (executor.command || (executor.code && executor.language)) &&
        Number.isInteger(executor.timeout) &&
        executor.timeout >= 0
    )
      ? ""
      : "There must be at least 1 executor. Each executor must have a command, platform, timeout in whole seconds, and executor.";
  // Caldera keeps one command for each platform and executor, the last one
  const kinds = (abilityToEdit.value.executors ?? []).map(({ platform, name }) => `${name} on ${getSystemName(platform)}`);
  const twice = kinds.find((kind, index) => kinds.indexOf(kind) !== index);
  if (twice) validation.executors ||= `There are two executors for ${twice}. Caldera would keep only the last one.`;

  if (Object.keys(validation).every((k) => !validation[k])) {
    const ability = abilityToEdit.value;
    // The window may have been closed or show another ability in the meantime
    const isStillShown = () => abilityToEdit.value === ability;
    // The target is optional. Some requirements compare it as soon as the key is there, so an empty one is left out.
    const requirements = ability.requirements.flatMap(({ relationship_match }) => relationship_match ?? []);
    const parsers = ability.executors.flatMap((executor) => executor.parsers ?? []).flatMap(({ parserconfigs }) => parserconfigs ?? []);
    [...requirements, ...parsers].filter(({ target }) => !target).forEach((row) => delete row.target);
    isSaving.value = true;
    saveError.value = "";
    try {
      await abilityStore.saveAbility($api, ability, props.creating);
      if (isStillShown()) emit("close");
    } catch (error) {
      // The window stays open with the changes in it
      console.error("Error saving ability", error);
      const result = isRefused(error)
        ? "The ability was not saved."
        : "It is not known whether the ability was saved. Look at the list of abilities before you try again.";
      if (isStillShown()) saveError.value = `${result} ${describeError(error)}`;
    }
    if (isStillShown()) isSaving.value = false;
  }
}

async function deleteAbility() {
  const { ability_id } = abilityToEdit.value;
  const isDeleted = await changeOnce("ability", "deleted", () => abilityStore.deleteAbility($api, ability_id), ability_id);
  // The window can show another ability by now
  if (isDeleted && abilityToEdit.value.ability_id === ability_id) emit("close");
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': props.active }")
    .modal-background(@click="emit('close')")
    .modal-card.is-large(ref="card" role="dialog" aria-modal="true" aria-labelledby="edit-ability-title")
        header.modal-card-head 
            p#edit-ability-title.modal-card-title {{ props.creating ? 'Create' : 'Edit' }} Ability
        //- What is changed while the server saves would be neither sent nor kept
        .modal-card-body.content.m-0(:inert="isSaving || null")
            form(@submit.prevent)
                label.label Ability ID
                .field(v-if="!props.creating")
                    .control
                        input.input(v-model="abilityToEdit.ability_id" disabled)
                .field(v-else)
                    p.is-italic ID will be automatically created
                .field
                    label.label Name
                    .control
                        input.input(v-model="abilityToEdit.name" :class="{ 'is-danger': validation.name }")
                        p.has-text-danger {{ validation.name }}
                .field
                    label.label Description
                    .control
                        textarea.textarea(v-model="abilityToEdit.description")
                .field
                    label.label Tactic
                    .control(v-if="tactics.length > 0")
                        AutoSuggest(v-model="abilityToEdit.tactic" :items="tactics" :isDanger="!!validation.tactic" placeholder="Tactic")
                        p.has-text-danger {{ validation.tactic }}
                .field
                    label.label Technique ID
                    .control(v-if="techniqueIds.length > 0")
                        AutoSuggest(v-model="abilityToEdit.technique_id" :items="techniqueIds" :isDanger="!!validation.techniqueId" placeholder="Technique ID")
                        p.has-text-danger {{ validation.techniqueId }}
                .field
                    label.label Technique Name
                    .control(v-if="techniqueNames.length > 0")
                        AutoSuggest(v-model="abilityToEdit.technique_name" :items="techniqueNames" :isDanger="!!validation.techniqueName" placeholder="Technique Names")
                        p.has-text-danger {{ validation.techniqueName }}
                .field
                    label.label Options
                    .control
                        input(type="checkbox" v-model="abilityToEdit.singleton")
                        span.ml-3 Singleton
                .field
                    .control
                        input(type="checkbox" v-model="abilityToEdit.repeatable")
                        span.ml-3 Repeatable
                .field
                        .control
                            input(type="checkbox" v-model="abilityToEdit.delete_payload")
                            span.ml-3 Delete payload
            p.has-text-centered Executors
            p.has-text-danger {{ validation.executors }}
            .has-text-centered
                button.button.is-primary.mb-4(@click="addExecutor()")
                    span.icon
                        font-awesome-icon(icon="fas fa-plus")
                    span Add Executor
            .box(v-for="(executor, index) in abilityToEdit.executors" :key="index + (abilityToEdit.ability_id ? abilityToEdit.ability_id : 0)")
                button.button.delete-btn(@click="abilityToEdit.executors.splice(index, 1)")
                    span.icon
                        font-awesome-icon(icon="fas fa-times")
                form(@submit.prevent)
                    .field
                        label.label Platform
                        .control
                            .select
                                select(v-model="executor.platform")
                                    option(v-for="platform in Object.keys(platforms)" :value="platform") {{ getSystemName(platform) }}
                    .field
                        label.label Executor
                        .control
                            .select
                                select(v-model="executor.name")
                                    option(v-for="exec in platforms[executor.platform]" :value="exec") {{ exec }}
                    .field.is-grouped.is-grouped-multiline
                        label.label Payloads
                        br
                        .control(v-if="executor.payloads.length === 0" class="ml-4")
                            span.tag.is-light No payloads
                        .control(v-for="(payload, idx) in executor.payloads" class="ml-4")
                          .tags.has-addons.is-flex-wrap-nowrap.is-align-items-stretch
                            span.tag.is-value.is-primary {{ payload }}
                            a.tag.is-delete(v-pressable aria-label="Remove" @click="executor.payloads.splice(idx, 1)")
                    .field
                        .control.mt-3
                            div.select.is-small.is-multiple.is-fullwidth
                              select.select.is-multiple(multiple size="6")
                                template(v-for="payload in payloads")
                                  option(v-if="executor.payloads.indexOf(payload) === -1" @click="executor.payloads.push(payload)") {{ payload }}
                    .field
                        label.label Command
                        .control
                            CodeEditor(v-model="executor.command" :key="index" language="bash" line-numbers)
                    .field
                        label.label Timeout
                        .control
                            input.input(type="number" v-model="executor.timeout")
                    .field
                      label.label Cleanup
                      .field.has-addons(v-for="(cleanup, index) of executor.cleanup")
                          .control.is-expanded
                              CodeEditor(v-model="executor.cleanup[index]" :key="index" language="bash" line-numbers)
                          .control
                              a.button(v-pressable aria-label="Remove" @click="executor.cleanup.splice(index, 1)")
                                  span.icon
                                      font-awesome-icon(icon="fas fa-times")
                      button.button(type="button" @click="executor.cleanup.push('')")
                          span.icon
                              font-awesome-icon(icon="fas fa-plus")
                          span Add Cleanup Command
                    .field
                      label.label Requirements
                      .field.has-addons(v-for="(requirement, index) of abilityToEdit.requirements")
                          .control.is-expanded
                            .field
                              span Requirement Module
                              .control
                                input.input(type="text" v-model="abilityToEdit.requirements[index].module" placeholder="Requirement Module")
                            .field
                              span Source
                              .field.has-addons(v-for="(relationship, r_index) of abilityToEdit.requirements[index].relationship_match")
                                .field.is-flex-grow-1
                                  .control
                                    input.input(type="text" v-model="abilityToEdit.requirements[index].relationship_match[r_index].source" placeholder="Source")
                                .field.is-flex-grow-1
                                  .control
                                    input.input(type="text" v-model="abilityToEdit.requirements[index].relationship_match[r_index].edge" placeholder="Edge [optional]")
                                .field.is-flex-grow-1
                                  .control
                                    input.input(type="text" v-model="abilityToEdit.requirements[index].relationship_match[r_index].target" placeholder="Target [optional]")
                          .control
                              a.button(v-pressable aria-label="Remove" @click="abilityToEdit.requirements.splice(index, 1)")
                                  span.icon
                                      font-awesome-icon(icon="fas fa-times")
                      button.button(type="button" @click="abilityToEdit.requirements.push({module: '',relationship_match:[{source:'', edge:'',target:''}]})")
                          span.icon
                              font-awesome-icon(icon="fas fa-plus")
                          span Add Requirement
                    .field
                      label.label Parsers
                      .field.has-addons(v-for="(parser, index) of executor.parsers")
                          .control.is-expanded
                            .field
                              span Parser Module
                              .control
                                input.input(type="text" v-model="executor.parsers[index].module" placeholder="Parser Module")
                            .field
                              span Output Source(s)
                                .field.has-addons(v-for="(parserconfig, pc_index) of executor.parsers[index].parserconfigs")
                                    .field.is-flex-grow-1
                                      .control
                                        input.input(type="text" v-model="executor.parsers[index].parserconfigs[pc_index].source" placeholder="Output Source")
                                    .field.is-flex-grow-1
                                      .control
                                        input.input(type="text" v-model="executor.parsers[index].parserconfigs[pc_index].edge" placeholder="Output Edge [optional]")
                                    .field.is-flex-grow-1
                                      .control
                                        input.input(type="text" v-model="executor.parsers[index].parserconfigs[pc_index].target" placeholder="Output Target [optional]")
                          .control
                              a.button(v-pressable aria-label="Remove" @click="executor.parsers.splice(index, 1)")
                                  span.icon
                                      font-awesome-icon(icon="fas fa-times")
                      button.button(type="button" @click="executor.parsers.push({module: '', parserconfigs: [{source:'', edge:'', target:''}]})")
                          span.icon
                              font-awesome-icon(icon="fas fa-plus")
                          span Add Parser
            p.has-text-danger(v-if="abilityToEdit.executors && abilityToEdit.executors.length") {{ validation.executors }}
            .has-text-centered
                button.button.is-primary.mb-4(v-if="abilityToEdit.executors && abilityToEdit.executors.length" @click="addExecutor()")
                    span.icon
                        font-awesome-icon(icon="fas fa-plus")
                    span Add Executor
        div(role="alert")
            .notification.is-danger.is-radiusless(v-if="saveError") {{ saveError }}
        footer.modal-card-foot.is-flex.is-justify-content-space-between
            .is-flex
                button.button(@click="setAbilityToEdit()" :disabled="isSaving") 
                    span.icon
                        font-awesome-icon(icon="fas fa-undo")
                    span Reset
                button.button.is-danger.is-outlined(v-if="!props.creating" @click="deleteAbility()" :disabled="isSaving") 
                    span.icon
                        font-awesome-icon(icon="fas fa-trash")
                    span Delete
            .is-flex
                button.button(@click="emit('close')") Cancel 
                button.button.is-primary(:class="{ 'is-loading': isSaving }" @click="validateAndSave()" :disabled="isSaving")
                    span.icon
                        font-awesome-icon(icon="fas fa-save") 
                    span {{ props.creating ? "Create" : "Save" }} 
</template>

<style scoped>
.box {
  position: relative;
}
/* The cross stays beside a long name */
.tag.is-delete {
  flex: none;
  height: auto;
}

.delete-btn {
  position: absolute;
  top: 18px;
  right: 20px;
}
</style>
