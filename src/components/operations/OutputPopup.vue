<script setup>
import { computed, onMounted } from "vue";

import { useLinkOutput } from "@/utils/linkOutput";

const props = defineProps({
    link: Object
});

const facts = computed(() => props.link.facts);

const { stdout, stderr, emptyText, getLinkOutput, retryIfFailed } = useLinkOutput(() => props.link);

onMounted(() => {
    getLinkOutput();
});

// The table calls this each time the popup opens.
defineExpose({ retryIfFailed });
</script>

<template lang="pug">
label.label Facts
.box.p-0(v-if="facts.length")
    table.table.is-fullwidth
        thead
            tr
                th Name
                th Value
                th Score
        tbody
            tr(v-for="fact in facts")
                td {{ fact.name }}
                td {{ fact.value }}
                td {{ fact.score }}
span.is-family-monospace.is-size-7(v-else) No facts collected

label.label.mt-2 Standard Output
.box.p-0(v-if="stdout")
    pre.m-0.pt-2.pb-2 {{ stdout }}
span.is-family-monospace.is-size-7(v-else) {{ emptyText }}

label.label.mt-2 Standard Error
template
.box.p-0(v-if="stderr")
    pre.m-0.pt-2.pb-2 {{ stderr }}
span.is-family-monospace.is-size-7(v-else) {{ emptyText }}
</template>
