<script setup>
const isOpen = defineModel({ type: Boolean, required: true });
const props = defineProps({
  // The id of what it opens
  controls: { type: String, required: true },
  label: { type: String, required: true },
});
</script>

<template lang="pug">
button.details(type="button" :aria-expanded="isOpen" :aria-controls="props.controls" :aria-label="`Details, ${props.label}`" @click="isOpen = !isOpen")
    | Details
    span.arrow(aria-hidden="true") {{ isOpen ? "▾" : "▸" }}
</template>

<style scoped>
.details {
  padding: 0;
  border: 0;
  background: none;
  color: var(--dim);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
.details:hover {
  color: white;
}
.arrow {
  display: inline-block;
  margin-left: 0.3rem;
}
</style>
