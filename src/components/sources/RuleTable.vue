<script setup>
import { inject } from "vue";
import { storeToRefs } from "pinia";

import { useSourceStore } from "@/stores/sourceStore.js";
import { useTraitGroups } from "@/utils/traitGroups.js";

const $api = inject("$api");

const sourceStore = useSourceStore();
const { selectedSource } = storeToRefs(sourceStore);

const {
    groups: ruleGroups,
    itemToEdit: ruleToEdit,
    startEditing,
    stopEditing,
} = useTraitGroups(() => selectedSource.value.rules);

function addRule(trait = "") {
    const rule = { trait, action: "ALLOW", match: "" };
    selectedSource.value.rules.push(rule);
    startEditing(rule);
}

function removeRule(rule) {
    const rules = selectedSource.value.rules;
    rules.splice(rules.indexOf(rule), 1);
    saveRules();
}

async function saveRules() {
    stopEditing();
    await sourceStore.saveSource($api);
} 
</script>

<template lang="pug">
.buttons.m-0
    button.button(@click="addRule()")
        span.icon
            font-awesome-icon(icon="fas fa-plus")
        span Add Rule

table.table.is-striped.is-fullwidth
    thead
        tr
            th(style="min-width: 10rem") Trait
            th Action
            th Match
            th
    tbody(v-for="group of ruleGroups" :key="group.trait")
        tr
            th(colspan="3" scope="rowgroup") {{ group.trait || "---" }}
            td
                button.button.is-small(v-if="group.trait" @click="addRule(group.trait)")
                    span.icon
                        font-awesome-icon(icon="fas fa-plus")
                    span Add Match
        tr(v-for="rule of group.items")
            td 
                input.input(v-if="ruleToEdit === rule" v-model="rule.trait" placeholder="Rule trait")
            td 
                .control(v-if="ruleToEdit === rule")
                    input.switch#ruleAction(
                        :checked="rule.action === 'ALLOW'" 
                        type="checkbox" 
                        @change="rule.action === 'ALLOW' ? rule.action = 'DENY' : rule.action = 'ALLOW'"
                    )
                    label.label(for="ruleAction") {{ rule.action }} 
                span.tag(v-else :class="{ 'is-success': rule.action === 'ALLOW', 'is-danger': rule.action === 'DENY' }") {{ rule.action }}
            td 
                input.input(v-if="ruleToEdit === rule" v-model="rule.match" placeholder="Rule match")
                span(v-else) {{ rule.match }}
            td
                .buttons
                    button.button.is-primary(
                            v-if="ruleToEdit === rule" @click="saveRules()"
                            :disabled="!rule.trait || !rule.match"
                            )
                        span.icon
                            font-awesome-icon(icon="fa-save")
                    button.button(v-else @click="startEditing(rule)")
                        span.icon
                            font-awesome-icon(icon="fa-pencil-alt")
                    button.button.is-danger.is-outlined(@click="removeRule(rule)")
                        span.icon
                            font-awesome-icon(icon="fa-trash")

</template>
