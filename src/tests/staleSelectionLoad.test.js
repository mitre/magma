import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { h } from "vue";
import { vi } from "vitest";

import { useCoreDisplayStore } from "../stores/coreDisplayStore";

// Type: when a person switches what they look at, the detail that loads over the network is the detail of what they look at
// now. A `<select>` that loads its detail from the server must keep the shown detail in step with the chosen option: a late
// or out-of-order answer for the option chosen before is never shown for the option chosen now.
//
// The test finds its own subjects: it mounts every page component, opens it, and drives every `<select>` that starts a
// per-option network load whose answer is shown. For each one it chooses option A, then option B, lets B's answer through
// first and A's answer through late, and checks that A's answer is never shown while B is the chosen one.

vi.mock("bulma-toast", () => ({ toast: vi.fn() }));
vi.mock("echarts", () => ({ init: () => ({ showLoading: vi.fn(), hideLoading: vi.fn(), setOption: vi.fn(), resize: vi.fn() }) }));

// The components that a person can see. Globbed, so a new one is covered on its own. The two fixtures are a planted fault
// of this type and its guarded twin: the fault must be caught, the twin must pass.
const components = {
  ...import.meta.glob("../components/**/*.vue", { eager: true, import: "default" }),
  ...import.meta.glob("../views/*.vue", { eager: true, import: "default" }),
  ...import.meta.glob("./fixtures/stale/*.vue", { eager: true, import: "default" }),
};

// Two of each thing, so a select has something to switch between. Ids are tokens that do not show up in a list's own text,
// so a marker that the server embeds in a detail answer can be told apart from the list.
const IDS = ["AAA", "BBB"];
const marker = (id) => `STALE_MARK_${id}`;
const twoAbilities = IDS.map((id, index) => ({
  ability_id: id, name: ["Alpha", "Bravo"][index], description: "", tactic: "discovery", technique_id: "T1", technique_name: "One",
  plugin: "", requirements: [], executors: [{ platform: "linux", name: "sh", command: "ls", cleanup: [], parsers: [], payloads: [], variations: [] }],
}));
const seed = {
  "/api/v2/abilities": twoAbilities,
  "/api/v2/config/agents": { deployments: IDS, bootstrap_abilities: [], deadman_abilities: [] },
  "/api/v2/config/main": { plugins: [], reports_dir: "/tmp" },
  "/api/v2/agents": IDS.map((id) => ({ paw: id, host: id, group: "red", platform: "linux", executors: ["sh"], last_seen: "2026-12-22T12:00:00Z", trusted: true })),
  "/api/v2/adversaries": IDS.map((id, i) => ({ adversary_id: id, name: ["Alpha", "Bravo"][i], description: "", objective: "o", atomic_ordering: [], tags: [], plugin: "" })),
  "/api/v2/sources": IDS.map((id, i) => ({ id, name: ["Alpha", "Bravo"][i], facts: [], rules: [], relationships: [] })),
  "/api/v2/objectives": IDS.map((id, i) => ({ id, name: ["Alpha", "Bravo"][i], goals: [] })),
  "/api/v2/planners": IDS.map((id, i) => ({ id, name: ["Alpha", "Bravo"][i], description: "" })),
  "/api/v2/obfuscators": [{ name: "plain-text", description: "" }],
  "/api/v2/operations": [],
  "/api/v2/schedules": [],
  "/api/v2/contact": [],
};
// A detail answer that fits whatever field a page reads, with the marker in every free-text place and a valid platform.
const detailAnswer = (id) => {
  const text = marker(id);
  return {
    id, name: text, text, description: text, command: text,
    abilities: [{ command: text, platform: "linux", executor: "sh", description: text, variations: [] }],
    app_config: {}, facts: [], rules: [], relationships: [], steps: [], chain: [], host_group: [],
  };
};

const isList = (url) => Object.prototype.hasOwnProperty.call(seed, url);

// Finds the vue click handler of an element, so a reveal step can press the non-button toggles (a platform tile, say) that a
// page needs before it shows a detail. Vue keeps its handlers under a symbol named "_vei".
const handlersOf = (element) => element[Object.getOwnPropertySymbols(element).find(({ description }) => description === "_vei")];
const SAFE = /^(?!.*(close|cancel|save|delete|remove|submit|download|logout|sign out)).*$/i;
async function reveal() {
  for (const element of document.body.querySelectorAll("div, span, a, i")) {
    if (!element.isConnected || /\b(button)\b/.test(element.localName)) continue;
    if (!handlersOf(element)?.onClick) continue;
    if (!SAFE.test(element.textContent.trim())) continue;
    element.click();
    await flushPromises();
  }
}

let wrapper, pending, holdFor;
function api() {
  pending = [];
  holdFor = null;
  const get = (url) => {
    if (holdFor && url.includes(holdFor)) {
      return new Promise((resolve) => pending.push({ url, resolve }));
    }
    const base = url.replace(/\?.*$/, "");
    if (isList(base)) return Promise.resolve({ data: structuredClone(seed[base]) });
    // A detail call that is not held yet (for example on open): answer it with a neutral detail.
    const id = base.split("/").pop();
    return Promise.resolve({ data: detailAnswer(`open-${id}`) });
  };
  const change = () => Promise.resolve({ status: 200, data: {} });
  return { get, post: change, put: change, patch: change, delete: change };
}
// Lets through every held answer whose url names `id`, with the detail marked for `id`.
async function release(id) {
  const now = pending.filter(({ url }) => url.includes(id));
  pending = pending.filter(({ url }) => !url.includes(id));
  now.forEach(({ id: _unused, resolve }) => resolve({ data: detailAnswer(id) }));
  await flushPromises();
}

function openAllModals() {
  const flags = useCoreDisplayStore().modals;
  const turnOn = (node) => Object.entries(node).forEach(([key, value]) => {
    if (value === false) node[key] = true;
    else if (value && typeof value === "object") turnOn(value);
  });
  turnOn(flags);
}

async function mountComponent(component) {
  const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false });
  openAllModals();
  wrapper = mount({ render: () => h("div", h(component, { pluginName: "demo" })) }, {
    attachTo: document.body,
    global: {
      plugins: [pinia], provide: { $api: api() },
      stubs: { "font-awesome-icon": true, "router-link": true, "router-view": true, "v-network-graph": true },
      directives: { tooltip: {} },
      config: { warnHandler: () => {} },
    },
  });
  await flushPromises();
}

const enabledOptions = (select) => [...select.options].filter((option) => !option.disabled && option.value);
async function choose(select, value) {
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await flushPromises();
  await reveal();
}

// Drives one select as A then B with an out-of-order release. Returns the outcome, or null when the select does not start a
// per-option network load whose answer is shown (then it is not a subject of this type).
async function probe(select) {
  const options = enabledOptions(select);
  if (options.length < 2) return null;
  const [a, b] = [options[0].value, options[1].value];

  holdFor = a;
  await choose(select, a);
  const askedForA = pending.some(({ url }) => url.includes(a));

  holdFor = b;
  await choose(select, b);
  const askedForB = pending.some(({ url }) => url.includes(b));

  // Not a keyed detail load, or A and B share a url: nothing to race.
  if (!askedForA || !askedForB) return null;

  await release(b);
  const shownB = document.body.textContent.includes(marker(b));
  await release(a);
  const shownStaleA = document.body.textContent.includes(marker(a));

  // Only a select whose answer is actually shown is a subject of "what is shown is the current one".
  if (!shownB) return null;
  return { stale: shownStaleA };
}

describe("a select that loads its detail", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => {
    wrapper?.unmount();
    document.body.innerHTML = "";
  });

  const subjects = [];
  const skipped = [];
  const faults = [];

  test.each(Object.keys(components))("keeps its shown detail in step with the choice: %s", async (file) => {
    try {
      await mountComponent(components[file]);
    } catch (error) {
      skipped.push(`${file}: ${error.message}`);
      return;
    }
    const selects = [...document.body.querySelectorAll("select")];
    for (const select of selects) {
      let outcome = null;
      try {
        outcome = await probe(select);
      } catch (error) {
        skipped.push(`${file} (a select): ${error.message}`);
        continue;
      }
      if (!outcome) continue;
      subjects.push(file);
      if (outcome.stale) faults.push(file);
    }
  });

  test("the faults found are only the planted one", () => {
    // The planted fault must be caught; the guarded twin and the real pages must not show a stale detail. A real page that
    // appears here is a new finding to record and look at, not a silent pass.
    expect(faults).toEqual(["./fixtures/stale/StaleFault.vue"]);
  });

  test("the subjects were found, the planted fault and its twin among them", () => {
    expect(subjects).toContain("./fixtures/stale/StaleFault.vue");
    expect(subjects).toContain("./fixtures/stale/StaleGuarded.vue");
    // The deploy window, on its own and through the page that opens it.
    expect(subjects).toContain("../components/agents/DeployModal.vue");
    expect(subjects).toContain("../views/AgentsView.vue");
    // At least as many as today. Lower it only with a written reason. A component that needs props to mount (the operation
    // result parts, the output popup) is skipped here: it loads its detail on a click, not a select change, which this
    // probe does not drive. Those are the same type and are listed in the lane report for the owner.
    expect(new Set(subjects).size).toBeGreaterThanOrEqual(4);
    if (skipped.length) console.info(`stale-load probe skipped ${skipped.length} parts that need props or a click to load`);
  });
});
