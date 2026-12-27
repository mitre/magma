<script setup>
import { computed, inject } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import { useCoreStore } from "@/stores/coreStore";
import { useCoreDisplayStore } from "@/stores/coreDisplayStore.js";
import { useAuthStore } from "@/stores/authStore.js";
import { pluginPath } from "@/utils/pluginUtil";
import { useOnce } from "@/utils/saving";
import PluginModal from "./PluginModal.vue";

const authStore = useAuthStore();
const coreDisplayStore = useCoreDisplayStore();
const coreStore = useCoreStore();
const { modals } = storeToRefs(coreDisplayStore);
const { enabledPlugins, availablePlugins, userSettings, hideDisabledPlugins } =
  storeToRefs(coreStore);
const { group, version } = storeToRefs(authStore);

const isRed = computed(() => group.value === "RED");
// magma is the web interface itself and has no page of its own
const menuPlugins = computed(() => availablePlugins.value.filter(({ name }) => name !== "magma"));

const router = useRouter();

const $api = inject("$api");
const { changeOnce } = useOnce();

try {
  await coreStore.getAvailablePlugins($api);
  await coreStore.getMainConfig($api);
  await authStore.getGroup($api);
} catch (error) {
  console.log(error);
}

function handleLogout() {
  coreDisplayStore.removeAllTabs();
  changeOnce("session", "ended", () => authStore.logout($api));
}

function openPluginWindow(pluginName = "") {
  if (!isRed.value) return;
  modals.value.core.selectedPlugin = pluginName;
  modals.value.core.showPluginPopup = true;
}
</script>

<template lang="pug">
#navigation(:class="{ 'collapsed': userSettings.collapseNavigation }")
    #expandCollapse
        a.icon(v-pressable aria-label="Menu" :aria-expanded="!userSettings.collapseNavigation" @click="coreStore.modifyUserSettings('collapseNavigation', !userSettings.collapseNavigation)")
            font-awesome-icon(:icon="userSettings.collapseNavigation ? 'fas fa-angles-right' : 'fas fa-angles-left'")
    #logo(v-if="!userSettings.collapseNavigation")
        img(v-pressable src="/src/assets/img/caldera-logo.png" alt="Caldera Logo" @click="router.push('/')")
    #logo-collapsed(v-if="userSettings.collapseNavigation")
        img(v-pressable src="/src/assets/img/caldera-logo-mtn.png" alt="Caldera Logo" @click="router.push('/')")
    #user-info(v-if="!userSettings.collapseNavigation")
      div.team-container
        span.icon(:class="{ 'is-red': group === 'RED', 'is-blue': group === 'BLUE'}")
          font-awesome-icon(icon="fas fa-user")
        span {{ version }}
    aside.menu(v-if="!userSettings.collapseNavigation")

        p.menu-label
            font-awesome-icon(icon="fas fa-flag").pr-2
            | Campaigns
        ul.menu-list
            li
                router-link.menu-item(to="/agents") agents
            li
                router-link.menu-item(to="/abilities") abilities
            li
                router-link.menu-item(to="/adversaries") adversaries
            li
                router-link.menu-item(to="/operations") operations
            li
              router-link.menu-item(to="/schedules") schedules
        p.menu-label.is-flex.is-align-items-center
            font-awesome-icon(icon="fas fa-puzzle-piece").pr-2
            | Plugins
            button.button.is-small.is-ghost.ml-auto.manage-plugins(v-if="isRed" aria-label="Manage plugins" v-tooltip="'Manage plugins'" @click="openPluginWindow()")
                font-awesome-icon(icon="fas fa-cog")
        ul.menu-list
            li(v-for="plugin in menuPlugins")
                a.menu-item(v-if="plugin.name === 'fieldmanual' && enabledPlugins.includes(plugin.name)" target="_blank" :href="'/docs/index.html'") {{ plugin.name }}
                router-link.menu-item(v-else-if="enabledPlugins.includes(plugin.name)" :to="pluginPath(plugin.name)") {{ plugin.name }}
                p.menu-item(v-pressable="isRed" v-else-if="!hideDisabledPlugins" :class="{ 'is-clickable': isRed }" @click="openPluginWindow(plugin.name)") {{ plugin.name }}
        p.menu-label
            font-awesome-icon(icon="fas fa-cog").pr-2
            | Configuration
        ul.menu-list
            li
                router-link.menu-item(to="/settings") settings
            li
                router-link.menu-item(to="/factsources") fact sources
            li
                router-link.menu-item(to="/objectives") objectives
            li
                router-link.menu-item(to="/contacts") contacts
            li
                router-link.menu-item(to="/exfilledfiles") exfilled files
            li
                router-link.menu-item(to="/payloads") payloads
        p.menu-label
            font-awesome-icon(icon="fas fa-book").pr-2
            | Resources
        ul.menu-list
            li
                router-link.menu-item(to="/planners") planners
            li
                router-link.menu-item(to="/obfuscators") obfuscators
            li
                a.menu-item(href="/api/docs" target="_blank")
                    | api docs
                    font-awesome-icon(icon="fas fa-external-link-alt").pl-1.is-size-7
        ul.menu-list.has-text-centered.mt-2
            li
                .menu-item.is-clickable(v-pressable @click="handleLogout()")
                    span.icon
                        font-awesome-icon(icon="fas fa-sign-out-alt")
                    span Log out
            .control.mt-2
                    input.switch.is-rounded(type="checkbox" id="disabled-plugins" name="disabled-plugins" v-model="hideDisabledPlugins")
                    label.label(for="disabled-plugins") Hide disabled plugins

    .is-flex.is-flex-direction-column.is-align-items-center(v-else)
        .dropdown.is-hoverable.mb-2
            .dropdown-trigger
                button.button(aria-haspopup="true" aria-controls="dropdown-menu")
                    span.icon.is-small
                        font-awesome-icon(icon="fas fa-flag")
            .dropdown-menu(role="menu")
                .dropdown-content.ml-2
                    router-link.dropdown-item(to="/agents") agents
                    router-link.dropdown-item(to="/abilities") abilities
                    router-link.dropdown-item(to="/adversaries") adversaries
                    router-link.dropdown-item(to="/operations") operations
                    router-link.dropdown-item(to="/schedules") schedules
        .dropdown.is-hoverable.mb-2
            .dropdown-trigger
                button.button(aria-haspopup="true" aria-controls="dropdown-menu")
                    span.icon.is-small
                        font-awesome-icon(icon="fas fa-puzzle-piece")
            .dropdown-menu(role="menu")
                .dropdown-content.ml-2
                    div(v-for="plugin in menuPlugins")
                        a.dropdown-item(v-if="plugin.name === 'fieldmanual' && enabledPlugins.includes(plugin.name)" target="_blank" :href="'/docs/index.html'") {{ plugin.name }}
                        router-link.dropdown-item(v-else-if="enabledPlugins.includes(plugin.name)" :to="pluginPath(plugin.name)") {{ plugin.name }}
                        p.dropdown-item(v-pressable="isRed" v-else :class="{ 'is-clickable': isRed }" @click="openPluginWindow(plugin.name)") {{ plugin.name }}
                    button.button.is-small.is-ghost(v-if="isRed" @click="openPluginWindow()")
                        font-awesome-icon(icon="fas fa-cog").pr-2
                        | Manage plugins
        .dropdown.is-hoverable.mb-2
            .dropdown-trigger
                button.button(aria-haspopup="true" aria-controls="dropdown-menu")
                    span.icon.is-small
                        font-awesome-icon(icon="fas fa-cog")
            .dropdown-menu(role="menu")
                .dropdown-content.ml-2
                    router-link.dropdown-item(to="/settings") settings
                    router-link.dropdown-item(to="/factsources") fact sources
                    router-link.dropdown-item(to="/objectives") objectives
                    router-link.dropdown-item(to="/contacts") contacts
                    router-link.dropdown-item(to="/exfilledfiles") exfilled files
                    router-link.dropdown-item(to="/payloads") payloads
        .dropdown.is-hoverable.mb-2
            .dropdown-trigger
                button.button(aria-haspopup="true" aria-controls="dropdown-menu")
                    span.icon.is-small
                        font-awesome-icon(icon="fas fa-book")
            .dropdown-menu(role="menu")
                .dropdown-content.ml-2
                    router-link.dropdown-item(to="/planners") planners
                    router-link.dropdown-item(to="/obfuscators") obfuscators
                    a.dropdown-item(href="/api/docs" target="_blank")
                        | api docs
                        font-awesome-icon(icon="fas fa-external-link-alt").pl-1.is-size-7

//- Modals
PluginModal(v-if="isRed")
</template>

<style scoped>
#logo {
  width: 100%;
  text-align: center;
}
#logo > img {
  max-height: var(--size-menu);
  cursor: pointer;
  padding: 1.5em 3em;
}
#logo-collapsed > img {
  width: auto;
  height: auto;
  max-height: 100%;
  max-width: 100%;
  /* Below the button that unfolds the menu */
  margin: 50px 0 15px;
  padding: 0 10px;
}

#navigation {
  position: relative;
  background-color: #060606;
  flex: none;
  width: var(--size-menu);
}
#navigation.collapsed {
  width: var(--size-menu-small);
}

#navigation {
  transition: width 0.5s ease;
}

#expandCollapse {
  position: absolute;
  top: 10px;
  right: 12px;
}

.menu {
  background-color: #060606;
  padding-bottom: 20px;
  user-select: none;
}

.menu-label {
  cursor: default;
  background: none !important;
  letter-spacing: 0.1em;
  color: white !important;
  padding: 8px;
  border-radius: 4px;
  margin: 0 10px;
}

.menu-item {
  padding: 0.25em 1.5em !important;
  border: 1px solid transparent;
  border-radius: 8px;
}

.manage-plugins {
  height: auto;
  padding: 0 0.25em;
}

p.menu-item {
  color: grey;
}
p.menu-item.is-clickable:hover {
  cursor: pointer;
  border: 1px solid grey;
}

p.dropdown-item {
  color: #999;
}
p.dropdown-item.is-clickable:hover {
  cursor: pointer;
  border: 1px solid grey;
  border-radius: 8px;
}

.dropdown-menu {
  top: 0;
  left: 100%;
  padding-top: 0;
}

.team-container {
  display: flex;
  flex-direction: row;
  justify-content: center;
  gap: 0.5rem;
}

.team-container {
  display: flex;
  flex-direction: row;
  justify-content: center;
  gap: 0.5rem;
}

.is-red {
  color: #c31;
}

.is-blue {
  color: hsl(204, 86%, 53%);
}
</style>
