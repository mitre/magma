<script setup>
import { computed, nextTick, onUpdated, ref, watch } from "vue";

import { MAX_WITHOUT_SEARCH } from "@/utils/utils";

const NO_VALUE = "(none)";

// A button of the bar, and below it the list of the values of one field
const props = defineProps({
    // Of the list, for its button
    id: { type: String, required: true },
    name: { type: String, required: true },
    values: { type: Array, required: true },
});
const isOpen = defineModel("isOpen", { type: Boolean, required: true });
const chosen = defineModel("chosen", { type: Array, required: true });

const root = ref(null);
const button = ref(null);
const list = ref(null);
const query = ref("");

const hasSearch = computed(() => props.values.length > MAX_WITHOUT_SEARCH || query.value !== "");
// A chosen value stays in sight whatever the search
const shown = computed(() => {
    const text = query.value.trim().toLowerCase();
    return props.values.filter(({ value }) => value.toLowerCase().includes(text) || chosen.value.includes(value));
});

// The button gets the keyboard first, because it can go together with its list
function close(options) {
    button.value.focus(options);
    isOpen.value = false;
}

function closeAtTheEnd(event) {
    const fields = list.value.querySelectorAll("input");
    if (event.target !== fields[event.shiftKey ? 0 : fields.length - 1]) return;
    event.preventDefault();
    close();
}

// Whatever else takes the keyboard keeps it
function closeWhenLeft({ target }) {
    if (!root.value.contains(target)) isOpen.value = false;
}
// A click belongs to the place where it began: text in the search box can be marked beyond the edge of the list
let beganHere = false;
const isHere = (event) => event.composedPath().includes(root.value);
function noteBeginning(event) {
    beganHere = isHere(event);
}
function closeFromOutside(event) {
    const isOwn = beganHere || isHere(event);
    beganHere = false;
    if (isOwn) return;
    // The place that was clicked stays in sight
    if (document.activeElement === document.body || root.value.contains(document.activeElement)) close({ preventScroll: true });
    // In a window that is not in front, a browser does not tell that this place has taken the keyboard
    else isOpen.value = false;
}

// The keyboard can be on the page itself, for example after a click on a field that cannot be used
function closeOnEscape({ key }) {
    if (key === "Escape") close();
}

// The list hears of these before the parts of the page do, because the graph keeps a click on a host to itself
const LISTENERS = Object.entries({ pointerdown: noteBeginning, click: closeFromOutside, focusin: closeWhenLeft, keydown: closeOnEscape });

watch(isOpen, async (isOpened, _, onCleanup) => {
    query.value = "";
    if (!isOpened) return;
    LISTENERS.forEach(([name, listener]) => document.addEventListener(name, listener, true));
    onCleanup(() => LISTENERS.forEach(([name, listener]) => document.removeEventListener(name, listener, true)));
    await nextTick();
    list.value?.querySelector("input")?.focus();
});

// The value with the keyboard can go while the list is open
onUpdated(() => {
    if (isOpen.value && document.activeElement === document.body) list.value.focus({ preventScroll: true });
});
</script>

<template lang="pug">
.dropdown(ref="root" :class="{ 'is-active': isOpen }")
    .dropdown-trigger
        button.button.is-small(ref="button" type="button" :class="{ 'is-primary': chosen.length }" :aria-label="chosen.length ? `${name}, ${chosen.length} chosen` : null" :aria-expanded="isOpen" :aria-controls="isOpen ? id : null" @click="isOpen = !isOpen")
            span {{ name }}
            strong.ml-1(v-if="chosen.length") {{ chosen.length }}
            span.icon.is-small
                font-awesome-icon(icon="fas fa-angle-down")
    .dropdown-menu(v-if="isOpen" ref="list" :id="id" role="group" :aria-label="name" tabindex="-1" @keydown.tab="closeAtTheEnd")
        .dropdown-content
            .px-3.pb-2(v-if="hasSearch")
                input.input.is-small(v-model="query" type="search" placeholder="Search" :aria-label="`Search ${name}`")
            .values
                label.px-3(v-for="{ value, count } in shown" :key="value" :class="{ 'is-empty': !count }")
                    input(type="checkbox" :value="value" v-model="chosen")
                    span.value {{ value || NO_VALUE }}
                    span {{ count }}
                p.help.px-3(v-if="!shown.length") No results
</template>

<style scoped>
.dropdown-menu {
    width: max-content;
    min-width: 14rem;
    max-width: min(28rem, calc(100vw - 2rem));
}
/* Its edge is seen on the rows below it */
.dropdown-content {
    border: 1px solid #5a5a5a;
}
/* In a small window the list begins below the first button of the bar, and is not wider than the bar, if that has room for a name */
@media (max-width: 1100px) {
    .dropdown {
        position: static;
    }
    .dropdown-menu {
        max-width: min(28rem, 100%);
    }
}
.values {
    max-height: 20rem;
    overflow-y: auto;
    /* Room for the frame of the focused tick */
    padding: 3px 0;
}
label {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    cursor: pointer;
}
label:hover {
    background-color: hsl(0, 0%, 21%);
}
.value {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}
.is-empty {
    color: #b5b5b5;
}
</style>
