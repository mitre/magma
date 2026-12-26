<script setup>
import { ref, inject } from "vue";

// A planted fault of the "stale selection load" type, unrelated to any real page. It loads a detail for the chosen option
// and shows it, WITHOUT checking that the option is still the chosen one when the answer comes. A late or out-of-order
// answer for the option chosen before is therefore shown. The type test must catch this.
const $api = inject("$api");
const chosen = ref("");
const detail = ref("");

async function load() {
    const response = await $api.get(`/api/v2/fixture_detail/${chosen.value}`);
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
