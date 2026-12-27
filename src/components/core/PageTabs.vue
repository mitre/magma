<script setup>
import { ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { storeToRefs } from "pinia";
import { useCoreDisplayStore } from "../../stores/coreDisplayStore.js";
import { useBoxSize } from "@/utils/boxSize";
import { pluginPath } from "@/utils/pluginUtil";

const coreDisplayStore = useCoreDisplayStore();

const { openTabs, activeTab } = storeToRefs(coreDisplayStore);

const route = useRoute();
const router = useRouter();

watch(route, (route, prevRoute) => {
    if (route.name === "NotFound") return;
    if (route.params.pluginName) {
        coreDisplayStore.addTab(
            route.params.pluginName,
            pluginPath(route.params.pluginName)
        );
    } else {
        coreDisplayStore.addTab(route.name, `${route.path}`);
    }
});

watch(activeTab, (tab, prevTab) => {
    if (!tab) router.push("/");
});

// With many open tabs the bar scrolls. The tab of the page is always in sight.
const bar = ref(null);
const showTab = () => bar.value.querySelector(".is-primary")?.parentElement.scrollIntoView?.({ block: "nearest", inline: "nearest" });
watch(activeTab, showTab, { flush: "post" });
useBoxSize(bar, showTab);

function closeTab(index, isActive) {
    coreDisplayStore.removeTab(index)
    if (openTabs.value.length && isActive) {
        let nextTab = (index - 1 < openTabs.value.length && index > 0) ? openTabs.value[index - 1] : openTabs.value[0];
        router.push(nextTab.path);
    }
}
</script>

<template lang="pug">
#tabs.is-flex.is-flex-direction-row(ref="bar")
    .tags.has-addons.mr-2.mb-0(v-for="(tab, index) in openTabs" @click="router.push(tab.path)")
        p.tag.is-large(v-pressable :class="{ 'is-primary': tab.name === activeTab }") {{ tab.name }}
        p.tag.is-large.is-delete(v-pressable :aria-label="`Close ${tab.name}`" @click.stop="closeTab(index, tab.name === activeTab)" :class="{ 'is-primary': tab.name === activeTab }")
</template>

<style scoped>
#tabs {
    align-items: center;
    height: var(--size-bar);
    overflow-x: auto;
    padding: 0 10px;
    position: sticky;
    top: 0;
    background-color: #111;
    z-index: 10;
}

.tags {
    flex: none;
}

.tag {
    background-color: #2c2c2c;
    padding: 15px;
    cursor: pointer;
    user-select: none;
}

.tag.is-delete:hover {
    background-color: #3f3f3f;
}
.tag.is-delete.is-primary:hover {
    background-color: #7400d2;
}
</style>
