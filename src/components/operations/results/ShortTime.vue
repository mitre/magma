<script setup>
import { computed } from "vue";

import { getShortTime } from "@/utils/utils";

// A time in few words. The day, the time zone and the end are in the title and for screen readers.
const props = defineProps({
  at: { type: String, required: true },
  until: { type: String, default: "" },
  // Of the operation
  start: { type: String, default: "" },
});

const time = computed(() => getShortTime(props.at, props.until, props.start));
</script>

<template lang="pug">
span(:title="time.full")
    span(aria-hidden="true") {{ time.short }}
    span.is-sr-only {{ time.full }}
</template>
