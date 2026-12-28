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

//- All other pages. The address has no name until the server has told who is there: only then is it known if this is the login page.
.is-flex.page-frame(v-else)
    Suspense(v-if="route.name")
        Navigation
        //- Keeps the room of the menu until the server has told what stands in it. Else the page is laid out twice.
        template(#fallback)
            .menu-room(:class="{ 'is-folded': coreStore.userSettings.collapseNavigation }")
    //- The menu reads from the server as soon as it is drawn, so until then there is only its room
    .menu-room(v-else :class="{ 'is-folded': coreStore.userSettings.collapseNavigation }")

    main
        PageTabs

        .p-4#router(:class="{ 'is-plugin': route.name === 'Plugin' }")
            router-view
</template>

<style scoped>
/* The menu and the page beside it. In a wide window they stand in the middle, in a small one the window scrolls. */
.page-frame {
    margin: 0 auto;
    max-width: var(--size-page);
    min-height: 100vh;
    min-width: var(--size-least);
}
.menu-room {
    background-color: #060606;
    flex: none;
    width: var(--size-menu);
}
.menu-room.is-folded {
    width: var(--size-menu-small);
}
main {
    flex: 1 1 0;
    min-width: 0;
}
#router {
    height: calc(100% - var(--size-bar));
}
</style>

<style>
/* GLOBAL STYLES */
@import "/src/assets/css/custom-bulma.css";
@import "/src/assets/css/sizes.css";

/* What scrolls by itself, such as a wide table, holds the words for a screen reader in it. Else the whole page would scroll, too. */
.modal-card-body,
.table-container {
    position: relative;
}

/* A long line scrolls inside its window. The window itself stays on the screen, with its buttons. */
.modal-card {
    max-width: calc(100vw - 2 * var(--size-edge));
}

/* What users and agents write can be long, without a space. It breaks anywhere, so that the buttons beside it stay on the
   screen. Our own words beside it stay whole. */
li,
h3,
.checkbox {
    overflow-wrap: anywhere;
}
/* In a table a word stays whole up to this width. A table with many columns has a smaller one for each. */
td {
    max-width: var(--size-col);
}
td,
:where(td) li {
    overflow-wrap: break-word;
}
/* A text beside something else in its cell gives way in the same way */
td .is-flex > span:not(.icon, .tag) {
    min-width: 0;
}
th,
label,
.is-whole {
    overflow-wrap: normal;
}
/* On the page of a plugin the plugin decides where a word may break. Its lists and fields have the same limits as ours. */
:where(.is-plugin) td,
:where(.is-plugin) li,
:where(.is-plugin) h3 {
    max-width: none;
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
    max-width: var(--size-field);
}

*::-webkit-scrollbar {
  background-color: #0000;
  width: 0.5rem;
  height: 0.5rem;
}
*::-webkit-scrollbar-thumb {
  background: #3f3f3f;
  border-radius: 10px;
  height: 3rem;
}
*::-webkit-scrollbar-corner {
  background-color: #0000;
  color: white;
}

.code {
    font-family: monospace;
}

.dropdown.searchable .dropdown-content {
    max-height: var(--size-list);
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
    height: 2rem;
    margin: 0 20px 0 10px;
    background-color: grey;
}
</style>
