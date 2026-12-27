<script setup>
import { computed, ref } from "vue";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore";
import { storeToRefs } from "pinia";
import { useDialog } from "@/utils/dialog";
import { getSystemName, sortSystems } from "@/utils/abilityUtil";
import { findVariables } from "@/utils/profileSteps";

const coreDisplayStore = useCoreDisplayStore();
const { modals } = storeToRefs(coreDisplayStore);

const props = defineProps({
    steps: { type: Array, required: true },
    // One for each step, see findDependencies()
    dependencies: { type: Array, required: true },
});

const card = ref(null);
useDialog(card, () => modals.value.adversaries.showFactBreakdown, close);

const breakdown = computed(() => {
    const collected = new Set(props.dependencies.flatMap((step) => step.collects));
    const required = new Set(props.dependencies.flatMap((step) => step.requires));
    return [
        ...[...required].map((fact) => ({ fact, type: collected.has(fact) ? "met" : "unmet" })),
        ...[...collected].filter((fact) => !required.has(fact)).map((fact) => ({ fact, type: "extra" })),
    ];
});

// One line for each variable of a command in each use of a step
const variables = computed(() => (
    props.steps.flatMap((step, index) => {
        const found = findVariables(step.ability);
        const traits = [...new Set(Object.values(found).flat())];
        return step.rows.flatMap((row, use) => traits.map((trait) => ({
            trait,
            step: `${index + 1}${step.rows.length > 1 ? `, use ${use + 1}` : ""}`,
            name: step.ability.name,
            values: sortSystems(Object.keys(found))
                .filter((system) => found[system].includes(trait))
                .map((system) => ({ system, value: row.values[system]?.[trait] ?? "" })),
        })));
    }).sort((a, b) => a.trait.localeCompare(b.trait))
));

function close() {
    modals.value.adversaries.showFactBreakdown = false;
}
</script>

<template lang="pug">
.modal(:class="{ 'is-active': modals.adversaries.showFactBreakdown }")
    .modal-background(@click="close()")
    .modal-card.is-large(ref="card" role="dialog" aria-modal="true" aria-labelledby="fact-breakdown-title")
        header.modal-card-head 
            p#fact-breakdown-title.modal-card-title Fact Breakdown
        .modal-card-body 
            p.help.tags.mb-1.has-text-centered
                span.tag.is-success Required and Collected
                span.tag.is-warning Required and not Collected
                span.tag.is-black Collected but not Required
            hr.mt-2
            .tags(v-if="breakdown.length")
                span.tag(v-for="fact in breakdown" :class="{ 'is-warning': fact.type === 'unmet', 'is-success': fact.type === 'met' }")
                    span.icon
                        font-awesome-icon(v-if="fact.type === 'unmet'" icon="fas fa-exclamation-triangle")
                        font-awesome-icon(v-if="fact.type === 'met'" icon="fas fa-check")
                        font-awesome-icon(v-if="fact.type === 'extra'" icon="fas fa-minus")
                    span {{ fact.fact }}
            p(v-else) No facts to show
            template(v-if="variables.length")
                h2.mt-5.mb-2 Variables in the commands
                .table-container
                    table.table.is-fullwidth.is-narrow
                        thead
                            tr
                                th Variable
                                th Step
                                th Ability
                                th Values in the step
                        tbody
                            tr(v-for="variable in variables")
                                td {{ variable.trait }}
                                td {{ variable.step }}
                                td {{ variable.name }}
                                td
                                    p(v-for="{ system, value } in variable.values" :key="system")
                                        | {{ getSystemName(system) }}:&#32;
                                        code(v-if="value.trim()") {{ value }}
                                        template(v-else) none
        footer.modal-card-foot.is-flex.is-justify-content-flex-end 
            button.button(@click="close()") Close
</template>

<style scoped>
.table {
    background: none;
}
.table code {
    color: inherit;
    white-space: pre-wrap;
}
.table th,
.table td {
    padding: 0.5em;
    overflow-wrap: anywhere;
}
</style>
