<script setup>
import { ref, inject } from "vue";

// The control twin of StaleFault.vue: the same shape, but it remembers which option it asked for and shows the answer only
// while that option is still the chosen one. The type test must let this one pass.
const $api = inject("$api");
const chosen = ref("");
const detail = ref("");

async function load() {
    const requested = chosen.value;
    detail.value = "";
    const response = await $api.get(`/api/v2/fixture_detail/${requested}`);
    if (requested !== chosen.value) return;
    detail.value = response.data.text;
}
</script>

<template>
    <select v-model="chosen" @change="load()">
        <option value="" disabled>pick</option>
        <option value="one">One</option>
        <option value="two">Two</option>
    </select>
    <pre>{{ detail }}</pre>
</template>
