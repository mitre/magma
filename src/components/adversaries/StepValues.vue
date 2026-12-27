<script setup>
import { isFoundOnly } from "@/utils/knownValues";
import { missingValues, skippedSystems } from "@/utils/profileSteps";
import { getSystemIcon, getSystemName, sortSystems } from "@/utils/abilityUtil";

// The rows of one step
const props = defineProps({
    rows: { type: Array, required: true },
});

function givenValues(row) {
    return sortSystems(Object.keys(row.values)).flatMap((system) => (
        Object.entries(row.values[system])
            .filter(([, value]) => value.trim())
            .map(([trait, value]) => ({ system, trait, value }))
    ));
}

function skippedText(row) {
    const systems = sortSystems(Object.keys(skippedSystems(row))).map(getSystemName);
    return systems.length ? `Skipped on ${systems.join(", ")}: no value` : "";
}

// Variables that the step sets for no system: any known value, or only what the agent found
function openTexts(row) {
    const set = givenValues(row).map(({ trait }) => trait);
    const open = [...new Set(Object.values(missingValues(row)).flat())].filter((trait) => !set.includes(trait));
    const [found, any] = [true, false].map((isFound) => open.filter((trait) => isFoundOnly(row.ability, trait) === isFound).join(", "));
    return [any && `Every known value of ${any}`, found && `Every value of ${found} found by the agent`].filter(Boolean);
}

// The name of a fact goes on in the next line after a dot, not inside a word
function atDots(text) {
    return text.match(/[^.]+\.*|\.+/g);
}
</script>

<template lang="pug">
.use(v-for="(row, index) in props.rows" :key="row.row_id")
    span.mr-2(v-if="props.rows.length > 1") Use {{ index + 1 }}
    span.value(v-for="{ system, trait, value } in givenValues(row)" :key="`${system} ${trait}`")
        font-awesome-icon.mr-1(:icon="getSystemIcon(system)")
        span.is-sr-only {{ getSystemName(system) }}
        template(v-for="part in atDots(trait)")
            | {{ part }}
            wbr
        | &#32;= #[code {{ value }}]
    span.has-text-warning(v-if="skippedText(row)") {{ skippedText(row) }}
    template(v-for="text in openTexts(row)" :key="text")
        | {{ " " }}
        span.open
            template(v-for="part in atDots(text)")
                | {{ part }}
                wbr
</template>

<style scoped>
.use {
    font-size: var(--size-letter-small);
    overflow-wrap: anywhere;
}
.use > span {
    margin-right: 0.75rem;
}
.value code {
    color: inherit;
    font-size: inherit;
    white-space: pre-wrap;
    padding: 0;
}
.open {
    color: #b5b5b5;
}
</style>
