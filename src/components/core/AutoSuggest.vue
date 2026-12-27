<script setup>
import { ref, onMounted } from 'vue';

const { modelValue, items, placeholder, isDanger } = defineProps({ 
    modelValue: String,
    items: Array,
    placeholder: String,
    isDanger: Boolean
});
const emit = defineEmits(['update:modelValue']);

let results = ref([]);
let isFocused = ref(false);
let isMouseover = ref(false);
const field = ref(null);
const list = ref(null);

onMounted(() => {
    getResults("");
})

function openList() {
    isFocused.value = true;
    getResults(modelValue || "");
}

function getResults(value) {
    results.value = items.filter((item) => {
        const a = item.toString().toLowerCase();
        const b = value.toLowerCase();
        return a.includes(b) && a !== b;
    });
}

// The list stays when the keyboard goes from the field into it
function leave(event) {
    isFocused.value = Boolean(list.value?.contains(event.relatedTarget));
}

function selectItem(result) {
    emit('update:modelValue', result);
    // The item goes away with its list. The keyboard goes on from the field, whose list stays closed
    field.value.focus();
    getResults(result);
    isFocused.value = false;
    isMouseover.value = false;
}

function updateValue(event) {
    emit('update:modelValue', event.target.value);
    isFocused.value = true;
    getResults(event.target.value);
}
</script>

<template lang="pug">
input.input(ref="field" type="text" :placeholder="placeholder" :value="modelValue" @input="updateValue" autocomplete="off" @focus="openList()" @click="openList()" @focusout="leave" :class="{ 'is-danger': isDanger }")
.results(ref="list" v-if="isFocused || isMouseover" @focusout="leave" @mouseenter="isMouseover = true" @mouseleave="isMouseover = false")
    a.dropdown-item(v-pressable v-for="result in results" @click="selectItem(result)") {{ result }}
</template>

<style scoped>
.results {
    background-color: hsl(0deg, 0%, 14%);
    border-radius: 8px;
    margin-top: 4px;
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 20;
    width: 100%;
    overflow-y: scroll;
    max-height: var(--size-list);
}
/* A long entry goes on in the next line */
.results .dropdown-item {
    overflow-wrap: anywhere;
    padding-right: 1rem;
    white-space: normal;
}
</style>
