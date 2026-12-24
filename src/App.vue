<script setup>
import { onMounted } from "vue";
import { useRoute } from "vue-router";

import { useCoreStore } from "@/stores/coreStore";
import Navigation from "@/components/core/Navigation.vue";
import PageTabs from "@/components/core/PageTabs.vue";

const route = useRoute();
const coreStore = useCoreStore();

onMounted(() => {
    coreStore.getUserSettings();
})
</script>

<template lang="pug">
//- Login page
.is-fullwidth(v-if="route.name === 'login'")
    router-view

//- All other pages
.is-flex.is-flex-direction-row(v-else style="min-height: 100vh;")
    Suspense
        Navigation

    main
        PageTabs

        .p-4#router(:class="{ 'is-plugin': route.name === 'Plugin' }")
            router-view
</template>

<style scoped>
#router {
    height: calc(100% - 55px);
    margin-top: 55px;
}
</style>

<style>
/* GLOBAL STYLES */
@import "/src/assets/css/custom-bulma.css";

main {
    width: calc(100% - 220px);
}

/* A long line scrolls inside its window. The window itself stays on the screen, with its buttons. */
.modal-card {
    max-width: calc(100vw - 40px);
}

/* What users and agents write can be long, without a space. It breaks anywhere, so that the buttons beside it stay on the
   screen. Our own words beside it stay whole. */
td,
li,
h3,
.checkbox {
    overflow-wrap: anywhere;
}
th,
label,
.is-whole {
    overflow-wrap: normal;
}
/* A plugin decides about its own page */
:where(.is-plugin) td,
:where(.is-plugin) li,
:where(.is-plugin) h3 {
    overflow-wrap: normal;
}
/* A button or a tag that shows such a value. It gets a second line only when there is no room for one. */
.button.is-value,
.tag.is-value:not(body) {
    height: auto;
    overflow-wrap: anywhere;
    white-space: normal;
}
.button.is-value,
.control {
    max-width: 100%;
}
/* The buttons of a row stay beside each other */
td .buttons {
    flex-wrap: nowrap;
}
/* The open list still shows the whole name */
.select:not(.is-fullwidth, .is-multiple) {
    max-width: 22rem;
}

*::-webkit-scrollbar {
  background-color: #0000;
  width: 8px;
  height: 8px;
}
*::-webkit-scrollbar-thumb {
  background: #3f3f3f;
  border-radius: 10px;
  height: 50px;
}
*::-webkit-scrollbar-corner {
  background-color: #0000;
  color: white;
}

.code {
    font-family: monospace;
}

.dropdown.searchable .dropdown-content {
    max-height: 300px;
    overflow-y: scroll;
}
.dropdown.searchable .dropdown-trigger {
    width: 100%;
}
.dropdown.searchable .dropdown-menu {
    width: 100%;
}

.is-fullwidth {
    width: 100%;
}

/* The field for a file cannot be seen. Its button shows that the keyboard is there. */
.file-input:focus-visible + .file-cta {
    outline: 2px solid white;
    outline-offset: -2px;
}

.pointer {
    cursor: pointer;
}

.vr {
    width: 1px;
    height: 30px;
    margin: 0 20px 0 10px;
    background-color: grey;
}
</style>
