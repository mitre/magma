<script setup>
import { computed, nextTick, onMounted, ref } from "vue";

import { conditionOf, CONDITIONS, countUnreadable, isEndless, isReadable, readObjective, runsEveryStep } from "@/utils/objective";
import { andMore } from "@/utils/utils";
import { checkForm, isServerDefault, newGoal, readForm, writeObjective } from "@/utils/objectiveForm";
import ObjectiveSummary from "./ObjectiveSummary.vue";

const props = defineProps({
  // Without one: a new objective
  objective: { type: Object, default: null },
  facts: { type: Array, default: () => [] },
  // False when the abilities could not be read
  knowsAbilities: { type: Boolean, default: true },
  // Older servers have no limits
  knowsLimits: { type: Boolean, default: false },
  error: { type: String, default: "" },
  isSaving: { type: Boolean, default: false },
});
const emit = defineEmits(["save", "cancel"]);

const OTHER = "other";
const form = ref(readForm(props.objective));
const element = ref(null);
const wasChecked = ref(false);
const missing = computed(() => checkForm(form.value, props.objective));
const preview = computed(() => (missing.value ? null : writeObjective({ ...form.value, description: "" }, null, props.knowsLimits)));
// Rows in which the user chose to type the name of a fact
const isTyped = ref(form.value.goals.map(() => false));
// Rows of a goal that could not be read. They are empty until the user fills them in.
const isLost = ref(form.value.goals.map((_, index) => index in (props.objective?.goals ?? []) && !isReadable(props.objective.goals[index])));
const unreadable = computed(() => form.value.goals.filter((goal, index) => isLost.value[index] && !goal.target.trim()).length);

const factOf = ({ target }) => props.facts.find((fact) => fact.trait === target);
const isOther = (goal, index) => isTyped.value[index] || Boolean(goal.target && !factOf(goal));

onMounted(() => element.value.querySelector("input").focus());

async function focusGoal(index) {
  await nextTick();
  const rows = element.value.querySelectorAll(".goal");
  rows[Math.min(index, rows.length - 1)].querySelector("select, button").focus();
}

function chooseFact(goal, index, choice) {
  isTyped.value[index] = choice === OTHER;
  goal.target = choice === OTHER ? "" : choice;
}

function chooseCondition(goal, operator) {
  goal.operator = operator;
  if (operator === "*") goal.value = "";
}

function addGoal() {
  form.value.goals.push(newGoal());
  isTyped.value.push(false);
  isLost.value.push(false);
  focusGoal(form.value.goals.length - 1);
}

function removeGoal(index) {
  form.value.goals.splice(index, 1);
  isTyped.value.splice(index, 1);
  isLost.value.splice(index, 1);
  focusGoal(index);
}

function describeOrigin(goal) {
  const fact = factOf(goal);
  if (!props.knowsAbilities) return "Not known which abilities find this.";
  if (!fact?.foundBy.length) return "No ability on this server finds this by itself.";
  return `Found by: ${fact.foundBy.slice(0, 3).join(", ")}${andMore(fact.foundBy.length, 3)}`;
}

function save() {
  wasChecked.value = true;
  if (!missing.value) emit("save", writeObjective(form.value, props.objective, props.knowsLimits));
}
</script>

<template lang="pug">
form.box(ref="element" @submit.prevent="save()" aria-label="Objective")
    .field(v-if="isServerDefault(props.objective)")
        p.label.mb-0 Name
        p {{ form.name }}
        p.help Profiles without an objective of their own use this one. Its name cannot be changed here.
    template(v-else)
        .field
            label.label(for="objective-name") Name
            input#objective-name.input(type="text" v-model="form.name" placeholder="For example: Find the users of this computer")
        .field
            label.label(for="objective-why") What do you want to learn? (optional)
            textarea#objective-why.textarea(rows="2" v-model="form.description" placeholder="For example: Do we notice someone looking around?")
    fieldset.field
        legend.label When should the operation stop?
        label.choice
            input(type="radio" name="objective-stop" value="end" v-model="form.stopWhen")
            |  After every step has run
        label.choice
            input(type="radio" name="objective-stop" value="found" v-model="form.stopWhen")
            |  As soon as it has found what I am looking for

    .field(v-if="form.stopWhen === 'found'")
        p.label.mb-1 What must it find?
        p.mb-2(v-if="unreadable") {{ countUnreadable(unreadable) }} Enter {{ unreadable === 1 ? "it" : "them" }} again.
        .goal(v-for="(goal, index) in form.goals" :key="index" role="group" :aria-label="`Line ${index + 1}`")
            .is-flex.is-flex-wrap-wrap.is-align-items-center
                span(v-if="isEndless(goal)") Go on after everything is found
                template(v-else)
                    span At least
                    input.input.count(type="number" min="1" v-model.number="goal.count" aria-label="How many")
                    .select
                        select(:value="isOther(goal, index) ? OTHER : goal.target" @change="chooseFact(goal, index, $event.target.value)" aria-label="What to find")
                            option(value="" disabled) Choose what to find
                            optgroup(label="Abilities can find this")
                                option(v-for="fact in facts.filter(({ foundBy }) => foundBy.length)" :key="fact.trait" :value="fact.trait") {{ fact.name }}
                            optgroup(label="Only in your fact sources" v-if="facts.some(({ foundBy }) => !foundBy.length)")
                                option(v-for="fact in facts.filter(({ foundBy }) => !foundBy.length)" :key="fact.trait" :value="fact.trait") {{ fact.name }}
                            option(:value="OTHER") Something else...
                    input.input.fact(v-if="isOther(goal, index)" type="text" v-model="goal.target" @input="isTyped[index] = true" placeholder="Fact name, for example host.user.name" aria-label="Fact name")
                    .select
                        select(:value="conditionOf(goal).operator" @change="chooseCondition(goal, $event.target.value)" aria-label="Condition")
                            option(v-for="condition in CONDITIONS" :key="condition.operator" :value="condition.operator") {{ condition.words }}
                    input.input.value(v-if="conditionOf(goal).operator !== '*'" type="text" v-model="goal.value" placeholder="Value" aria-label="Value")
                button.button(v-if="form.goals.length > 1" type="button" @click="removeGoal(index)" :aria-label="`Remove line ${index + 1}`") Remove
            p.help(v-if="goal.target && !isEndless(goal)")
                | {{ describeOrigin(goal) }} 
                code {{ goal.target }}
        button.button.mt-2(type="button" @click="addGoal()") Add another

    fieldset.field(v-if="props.knowsLimits")
        legend.label Limits
        p.mb-2(v-if="props.objective && !readObjective(props.objective).canBeRead") The limits could not be read. Enter them again.
        .limits
            label
                | Most steps
                input.input.count(type="number" v-model.number="form.max_steps" min="1" step="1" aria-describedby="objective-limits-help")
            label
                | Most minutes
                input.input.count(type="number" v-model.number="form.max_minutes" min="1" step="1" aria-describedby="objective-limits-help")
        p#objective-limits-help.help Leave empty for no limit.

    .preview(v-if="preview && !runsEveryStep(preview)")
        ObjectiveSummary(:objective="preview" :showName="false")
    div(role="alert")
        .notification.is-danger.mt-4.mb-0(v-if="wasChecked && missing") {{ missing }}
        .notification.is-danger.mt-4.mb-0(v-else-if="error") {{ error }}
    .buttons.mt-4
        button.button.is-primary(type="submit" :class="{ 'is-loading': isSaving }") Save
        button.button(type="button" @click="emit('cancel')") Cancel
</template>

<style scoped>
.choice {
  display: block;
  padding: 0.25rem 0;
}
.goal {
  border-top: 1px solid var(--dim, #555);
  padding: 0.6rem 0;
}
.goal .is-flex {
  gap: 0.5rem;
}
.limits {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1.5rem;
}
.limits .count {
  margin-left: 0.5rem;
}
.count {
  width: var(--size-field-small);
}
.fact {
  width: var(--size-field);
}
.value {
  width: var(--size-field);
}
/* The red of the theme cannot be read on a dark page */
code {
  color: inherit;
}
.preview {
  border-left: 3px solid var(--dim, #555);
  margin: 1rem 0;
  padding: 0.25rem 0.75rem;
}
</style>
