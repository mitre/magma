<script setup>
import { ref, reactive, watch, computed, inject } from "vue";
import { storeToRefs } from "pinia";
import { getLinkStatus } from "@/utils/operationUtil.js";
import { toast } from "bulma-toast";
import { getAgentTooltipText } from "@/utils/agentUtil.js";
import { getSystemName } from "@/utils/abilityUtil";
import { usePacedLoad } from "@/utils/liveUpdates";
import { fillBox, findBounds, findBox, findLabelMargin, findRing, findZoom, placeHosts, placeNote, ringsOf, shortenName } from "@/utils/hostPlaces";

import * as vNG from "v-network-graph";
import configData from "@/utils/graphConfig";
import { ForceLayout } from "v-network-graph/lib/force-layout";
import graphDataUrl from "@/public/operation_graph.json";

import { useOperationStore } from "@/stores/operationStore";
import { useCoreDisplayStore } from "@/stores/coreDisplayStore";
import { useAgentStore } from "@/stores/agentStore";
const $api = inject("$api");
const emit = defineEmits(["scroll"]);

const operationStore = useOperationStore();
const coreDisplayStore = useCoreDisplayStore();
const agentStore = useAgentStore();
const { modals } = storeToRefs(coreDisplayStore);

//Graph stuff
const graph = ref();
const graphBox = ref();
const tooltip = ref();
const hasError = ref(false);
const selectedNodeId = ref();
// What the library draws with. It knows at once how large and where everything is drawn, and the page only in the next frame.
let drawing;
const graphConfig = reactive(vNG.defineConfigs({
  ...configData,
  // The library would move the hosts by itself when it begins, also after the page has done it
  view: { ...configData.view, autoPanAndZoomOnLoad: false, onSvgPanZoomInitialized: (instance) => { drawing = instance; } },
  node: { ...configData.node, label: { ...configData.node.label, text: "label", margin: findLabelMargin } },
}));
let isSidebarOpen = ref(false);
let isGraphOpen = ref(true);

const nodes = reactive({});
const layouts = ref({
  nodes: {},
});

const edges = reactive({});
const paths = reactive({
  path1: { edges: [] },
});

const targetNodeId = ref("");
const tooltipOpacity = ref(0); // 0 or 1
const tooltipPos = ref({ left: "0px", top: "0px" });

const targetNodePos = computed(() => {
  const nodePos = layouts.value.nodes[targetNodeId.value];
  return nodePos || { x: 0, y: 0 };
});

// The operation whose hosts have a place
let placedID;
const { minZoomLevel, maxZoomLevel } = configData.view;
// Stays free at each side of the graph, in pixels
const EDGE = 8;
function findFree() {
  const { clientWidth, clientHeight } = graphBox.value ?? {};
  const free = { width: clientWidth - 2 * EDGE, height: clientHeight - 2 * EDGE };
  return free.width > 0 && free.height > 0 ? free : undefined;
}

// How large the page itself has drawn the hosts. Any other size was made by hand, and stays when the graph gets another size.
let shownZoom;
const isZoomedByHand = () => Math.abs(drawing?.getRealZoom() - shownZoom) > 0.01;
// Brings every host into sight, smaller when there are too many. If they do not all fit, at least the chosen one is whole.
function showAll() {
  const free = findFree();
  if (!drawing || !free || !Object.keys(nodes).length) return;
  const { left, right, top, bottom } = findBounds(nodes, layouts.value.nodes);
  shownZoom = Math.max(findZoom(nodes, layouts.value.nodes, free), minZoomLevel);
  drawing.applyAbsoluteZoomLevel(shownZoom, minZoomLevel, maxZoomLevel);
  drawing.pan({ x: EDGE + (free.width - shownZoom * (left + right)) / 2, y: EDGE + (free.height - shownZoom * (top + bottom)) / 2 });
  keepChosen();
}
// From a place in the graph to pixels
function toPixels({ x, y }) {
  const [pan, zoom] = [drawing.getPan(), drawing.getRealZoom()];
  return { x: pan.x + x * zoom, y: pan.y + y * zoom };
}
// How far a part has to move so that it lies between 0 and `room`
const findShift = (from, to, room) => (from < 0 ? -from : Math.min(0, room - to));
// The panel about a host takes room from the graph. The host itself stays in sight.
function keepChosen() {
  const place = layouts.value.nodes[selectedNodeId.value];
  if (!isSidebarOpen.value || !drawing || !findFree() || !nodes[selectedNodeId.value] || !place) return;
  const { left, right, top, bottom } = findBox(nodes[selectedNodeId.value], place);
  const [start, end] = [toPixels({ x: left, y: top }), toPixels({ x: right, y: bottom })];
  const { clientWidth, clientHeight } = graphBox.value;
  drawing.panBy({ x: findShift(start.x, end.x, clientWidth), y: findShift(start.y, end.y, clientHeight) });
}

// Hosts that were placed for a graph of another size get new places when some would be out of sight, and also when their names are
// small and would be clearly larger. While the panel is open they move only when all of them are in sight afterwards.
const SMALL = 0.75; // letters of 9 pixels
const CLEARLY = 1.2;
function placeAgain() {
  const free = findFree();
  if (!free || !Object.keys(nodes).length || isZoomedByHand()) return;
  const now = findZoom(nodes, layouts.value.nodes, free);
  if (now >= (isSidebarOpen.value ? minZoomLevel : SMALL)) return;
  const places = fillBox(nodes, free);
  const then = findZoom(nodes, places, free);
  if (then <= now * (now < minZoomLevel ? 1 : CLEARLY) || (isSidebarOpen.value && then < minZoomLevel)) return;
  layouts.value.nodes = places;
  showAll();
}

// Resolves to false when the server did not give the data
const buildGraph = async (options) => {
  const operationID = operationStore.currentOperation?.id;
  if (operationID) {
    const newNodes = {};
    const newEdges = {};
    const newPaths = {};
    // Get graph data
    try {
      // const graphData = graphDataUrl;
      const { data: graphData } = await $api.get(`/api/v2/operations/${encodeURIComponent(operationID)}/hosts`, options);
      if (operationID !== operationStore.currentOperation?.id) return;
      for (const hostKey in graphData.hosts) {
        const host = graphData.hosts[hostKey];
        newNodes[host.host] = {
          name: host.host,
          displayName: host.host,
          label: shortenName(host.host),
          platform: host.platform,
          reachable: host.reachable_hosts,
          ips: host.host_ip_addrs,
          agents: [],
          icon: `${host.platform}-icon`,
        };
        host.reachable_hosts.forEach((reachableHost) => {
          newEdges[`${host.host}-${reachableHost}`] = {
            source: host.host,
            target: reachableHost,
          };
          newPaths[`${host.host}-${reachableHost}`] = {
            edges: [`${host.host}-${reachableHost}`],
          };
        });
      }
      for (const agentKey in graphData.agents) {
        const agent = graphData.agents[agentKey];
        newNodes[agent.host].agents.push(agent);
      }
    } catch (error) {
      if (operationID !== operationStore.currentOperation?.id) return;
      if (!hasError.value) {
        toast({
          message:
            "Could not get operation graph data. See console for more information.",
          type: "is-danger",
          dismissible: true,
          pauseOnHover: true,
          duration: 5000,
        });
      }
      hasError.value = true;
      console.error(error);
      return false;
    }
    hasError.value = false;
    for (const node in nodes) {
      delete nodes[node];
    }
    // The places come first, else the library chooses its own
    const before = placedID === operationID ? layouts.value.nodes : {};
    const hasNew = Object.keys(newNodes).some((name) => !before[name]);
    const free = findFree();
    const places = placeHosts(newNodes, before, free?.width);
    // The first ones fill the graph. Later ones stand beside them, until they would be out of sight.
    const least = placedID === operationID ? minZoomLevel : 1;
    const isCrowded = hasNew && free && findZoom(newNodes, places, free) < least;
    layouts.value.nodes = isCrowded ? fillBox(newNodes, free) : places;
    placedID = operationID;
    Object.assign(nodes, newNodes);
    for (const edge in edges) {
      delete edges[edge];
    }
    // console.log(newEdges);
    Object.assign(edges, newEdges);
    for (const path in paths) {
      delete paths[path];
    }
    Object.assign(paths, newPaths);
    if (!nodes[targetNodeId.value]) targetNodeId.value = "";
    if (!nodes[selectedNodeId.value]) {
      selectedNodeId.value = undefined;
      isSidebarOpen.value = false;
    }
    if (hasNew) showAll();
  }
};

const getAgentRings = (agents) => {
  return ringsOf(agents).map(({ trusted }) => (trusted === true ? "#4a9" : "#F7DB89"));
};

const getHostIcon = (node) => {
  if (!node.icon) return "";
  for (const agent of node.agents) {
    if (agent.privilege !== "User") {
      return new URL(
        `../../assets/img/graph/${node.icon}-privileged.svg`,
        import.meta.url
      ).href;
    }
  }
  return new URL(`../../assets/img/graph/${node.icon}.svg`, import.meta.url).href;
};

async function downloadGraphAsSvg() {
  if (!graph.value) return;
  const text = await graph.value.exportAsSvgText();
  const url = URL.createObjectURL(new Blob([text], { type: "octet/stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "network-graph.svg"; // filename to download
  a.click();
  window.URL.revokeObjectURL(url);
}

// What the graph is made of. A change of anything else does not build it again.
const graphParts = computed(() => {
  const operation = operationStore.currentOperation;
  if (!operation) return "";
  return JSON.stringify([
    operation.id,
    // Agents find other hosts as facts
    [...new Set(operation.chain.flatMap(({ paw, host, facts }) => [paw, ...facts.map(({ unique }) => unique)].map((name) => `${host} ${name}`)))],
    operation.host_group.map(({ paw, host, platform, trusted, privilege, status, host_ip_addrs }) => [paw, host, platform, trusted, privilege, status, host_ip_addrs]),
  ]);
});
const buildAgain = usePacedLoad(buildGraph);
watch(graphParts, () => operationStore.currentOperation && buildAgain(operationStore.currentOperation.id), { immediate: true });

function placeTooltip() {
  if (!drawing || !tooltip.value || !targetNodeId.value) return;

  const { left, top } = placeNote(toPixels(targetNodePos.value), tooltip.value, graphBox.value);
  tooltipPos.value = { left: `${left}px`, top: `${top}px` };
}
// Its size is known only when its text is on the page
watch(() => [targetNodePos.value, tooltipOpacity.value], placeTooltip, { deep: true, flush: "post" });
// There is no graph before an operation is open
watch(graphBox, (box, before, onCleanup) => {
  if (!box) return;
  let timer;
  const watcher = new ResizeObserver(() => {
    // The panel opens and closes in many small steps. New places are for the last one.
    clearTimeout(timer);
    timer = setTimeout(placeAgain, 200);
    // The window, the menu or the panel took or gave room
    if (isZoomedByHand()) keepChosen();
    else showAll();
    placeTooltip();
  });
  watcher.observe(box);
  onCleanup(() => {
    watcher.disconnect();
    clearTimeout(timer);
  });
});

const previousHostActions = computed(() => {
  if (!operationStore.currentOperation || !selectedNodeId.value) return [];
  const previousHostActions = [];
  let curLinkIndex = operationStore.currentOperation.chain.length - 1;
  while (previousHostActions.length < 3 && curLinkIndex >= 0) {
    const curLink = operationStore.currentOperation.chain[curLinkIndex];
    if (curLink.host === nodes[selectedNodeId.value].name) {
      previousHostActions.push(curLink);
    }
    curLinkIndex--;
  }
  return previousHostActions;
});

const scrollToLink = (link) => {
  if (!link) return;
  const linkIndex = operationStore.currentOperation.chain.indexOf(link);
  if (linkIndex === -1) return;
  const linkElement = document.getElementById(`link-${linkIndex}`);
  if (!linkElement) return;
  linkElement.scrollIntoView({ behavior: "smooth", block: "center" });
  emit("scroll", linkElement);
};

// The graph does not follow each change of an agent
function openAgent({ paw, ...agent }) {
  const now = operationStore.currentOperation.host_group.find((other) => other.paw === paw);
  agentStore.selectedAgent = { paw, ...agent, ...now };
  modals.value.operations.showAgentDetails = true;
}

const eventHandlers = {
  "view:load": showAll,
  "node:pointerover": ({ node }) => {
    targetNodeId.value = node;
    tooltipOpacity.value = 1; // show
  },
  "node:pointerout": (_) => {
    tooltipOpacity.value = 0; // hide
  },
  "node:click": ({ node }) => {
    selectedNodeId.value = node;
    isSidebarOpen.value = true;
  },
};
</script>

<template lang="pug">
.graph-wrapper(v-if="operationStore.currentOperation")
  .graph-header.is-fullwidth.is-flex.is-flex-direction-row.is-align-items-center.is-justify-content-space-between(@click="isGraphOpen = !isGraphOpen")
    .left-graph-header.is-flex.is-flex-direction-row.is-align-items-center.is-3
      h3 {{operationStore.currentOperation.name}}
      button.button.ml-4(type="button" @click.stop="downloadGraphAsSvg")
        span Download Graph SVG
    span.icon(v-pressable role="button" aria-label="Show the graph" aria-expanded="false" v-if="!isGraphOpen")
      font-awesome-icon(icon="fas fa-plus")
    span.icon(v-pressable role="button" aria-label="Hide the graph" aria-expanded="true" v-if="isGraphOpen")
      font-awesome-icon(icon="fas fa-minus")
  .graph-container(:style="{height: isGraphOpen ? 'var(--size-graph)' : '0px'}")
    .tooltip-wrapper(ref="graphBox")
      v-network-graph.graph(ref="graph" :nodes="nodes" :edges="edges" :paths="paths" :event-handlers="eventHandlers" :configs="graphConfig" :layouts="layouts")
        defs
          clipPath(id="faceCircle" clipPathUnits="objectBoundingBox")
            circle(cx="0.5" cy="0.5" r="0.5")
        template(v-slot:override-node="{ nodeId, scale, config, ...slotProps }")
          circle.face-circle(:r="config.radius * scale" fill="#ffffff" v-bind="slotProps")
          image.face-picture(:x="-config.radius * scale" :y="-config.radius * scale" :width="config.radius * scale * 2" :height="config.radius * scale * 2" :xlink:href="getHostIcon(nodes[nodeId])" clip-path="url(#faceCircle)")
          circle.face-circle(v-for="(stroke, idx) in getAgentRings(nodes[nodeId].agents)" :r="findRing(idx) * scale" :key="idx" fill="none" :stroke="stroke" :stroke-width="3 * scale" v-bind="slotProps")
      .tooltip(ref="tooltip" :style="{...tooltipPos, opacity: tooltipOpacity}")
        span(v-if="targetNodeId") {{ nodes[targetNodeId].displayName }}
        span(v-if="targetNodeId") Platform: {{ getSystemName(nodes[targetNodeId].platform) }}
        div
          span(v-if="targetNodeId") {{nodes[targetNodeId].agents.length}} agent
          |
          span(v-if="targetNodeId && nodes[targetNodeId].agents.length != 1") s
    .sidebar(:style="{width: isSidebarOpen && isGraphOpen ? 'var(--size-beside)' : 'var(--size-menu-small)'}")
      button.button(v-if="!isSidebarOpen && isGraphOpen" type="button" @click="isSidebarOpen = true" :disabled="!selectedNodeId")
          span.icon
            font-awesome-icon(icon="fas fa-arrow-left")
      .sidebar-header(v-if="isSidebarOpen && isGraphOpen")
        button.button(type="button" @click="isSidebarOpen = false")
          span.icon
            font-awesome-icon(icon="fas fa-arrow-right")
        h3.node-text {{nodes[selectedNodeId].name}}
      table.table.sidebar-table(v-if="isSidebarOpen && isGraphOpen" :style="{opacity: !isSidebarOpen ? 0 : 1}")
        tbody(v-if="selectedNodeId")
          tr
            th Host Name
            td {{nodes[selectedNodeId].displayName}}
          tr
            th Platform
            td {{ getSystemName(nodes[selectedNodeId].platform) }}
          tr
            th IP Addresses
            td {{nodes[selectedNodeId].ips.join(", ")}}
          tr
            th Agents ({{nodes[selectedNodeId].agents.length}})
            td
              ul#agent-list
                li(v-for="agent in nodes[selectedNodeId].agents" :key="agent.id")
                  button.button.is-value.is-small(type="button" @click="openAgent(agent)"
                    :class="{'agent-button-trusted': agent.trusted, 'agent-button-untrusted': !agent.trusted}" v-tooltip="getAgentTooltipText(agent)") {{agent.paw}}
      span(v-if="isSidebarOpen && isGraphOpen" :style="{opacity: !isSidebarOpen ? 0 : 1}") Recent Actions
      table.table.sidebar-table(v-if="isSidebarOpen && isGraphOpen" :style="{opacity: !isSidebarOpen ? 0 : 1}")
        tbody(v-if="selectedNodeId")
          tr
            th Status
            th Ability
          tr.host-action(v-pressable v-for="action in previousHostActions" :key="action.id" @click="scrollToLink(action)")
            td.is-whole
              .is-flex.is-align-items-center(style="border-bottom-width: 0px !important")
                .link-status.mr-2(:style="{ color: getLinkStatus(action).color}")
                span(:style="{ color: getLinkStatus(action).color}") {{ getLinkStatus(action).text }}
            td {{action.ability.name}}
</template>

<style scoped>
/* A long name stays in the panel */
.node-text {
  min-width: 0;
  overflow-wrap: anywhere;
}

#agent-list {
  display: flex;
  flex-flow: row wrap;
  gap: 0.5rem;
}

.agent-button-trusted {
  color: #4a9;
  border-color: #4a9;
}

.agent-button-untrusted {
  color: #f7db89;
  border-color: #f7db89;
}

.host-action:hover {
  background-color: #4a4a4a;
  cursor: pointer;
}

.graph-header {
  cursor: pointer;
  gap: 1rem;
  padding-right: 1rem;
  padding-left: 1rem;
  background-color: #383838;
  padding-top: 0.8rem;
  padding-bottom: 0.8rem;
  border: 1px solid #8b00ff;
  border-bottom: 0px;
}

.graph-header:hover {
  background-color: #4a4a4a;
}

.graph-header h3 {
  font-size: 1.5rem;
  font-weight: 600;
}

.graph-container {
  width: 100%;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  margin-bottom: 1rem;
  border: 1px solid #8b00ff;
  border-top: 0px;
  /* min-height: 30rem; */
  transition: height 0.5s;
}

.graph {
  background-color: #000;
  border-right: 1px solid #8b00ff;
}

/* The graph takes what the panel leaves. The note about a host stays inside, also one that nobody sees any more. */
.tooltip-wrapper {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  position: relative;
}

.tooltip {
  top: 0;
  left: 0;
  opacity: 0;
  position: absolute;
  width: max-content;
  min-width: 8rem;
  max-width: 100%;
  font-size: var(--size-letter-small);
  padding: 5px;
  background-color: #000;
  border: 1px solid #fff;
  box-shadow: 0 0 5px #0b0b0b;
  transition: opacity 0.2s linear;
  pointer-events: none;
  display: flex;
  flex-direction: column;
}

.sidebar {
  flex: none;
  padding: 1rem;
  transition: width 0.5s;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

.sidebar-table {
  margin-top: 0.5rem;
  font-size: 0.89rem;
  border-radius: 8px;
  box-shadow: 0 0 5px #121212;
  width: 100%;
  flex-grow: 1;
}

.sidebar-header {
  display: flex;
  flex-direction: row;
  gap: 0.5rem;
  justify-content: space-between;
  align-items: center;
}
</style>
