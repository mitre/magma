import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

import { useCoreDisplayStore } from "../stores/coreDisplayStore";
import DeployModal from "../components/agents/DeployModal.vue";

// Some deploy commands have a field for the architecture. Nobody can guess the words that it takes, so the page gives
// examples. Each of them has to work for the system that is chosen.

// What Go builds for these systems, from "go tool dist list". 386 is there for Linux and Windows only.
const BUILDS = { linux: ["386", "amd64", "arm64"], windows: ["386", "amd64", "arm64"], darwin: ["amd64", "arm64"] };
const SYSTEMS = Object.keys(BUILDS);
const NAMES = { linux: "linux", windows: "windows", darwin: "mac" };
const FIELD = "agents.architecture";
const ability = { ability_id: "a-1", name: "Agent", description: "", executors: SYSTEMS.map((platform) => ({ platform, name: "sh" })) };
const abilities = SYSTEMS.map((platform) => ({ platform, executor: "sh", description: "", command: `get ${platform} #{${FIELD}} #{app.contact.http}`, variations: [] }));
const app_config = { [FIELD]: "amd64", "app.contact.http": "http://127.0.0.1:8888" };
const answers = { "/api/v2/config/agents": { deployments: [ability.ability_id] }, "/api/v2/abilities": [ability], "/api/v2/deploy_commands/a-1": { abilities, app_config } };

const showTooltip = (element, { value }) => element.setAttribute("data-tooltip", value?.content ?? value ?? "");
let wrapper;
beforeEach(async () => {
  const pinia = createPinia();
  setActivePinia(pinia);
  wrapper = mount(DeployModal, { global: { plugins: [pinia], provide: { $api: { get: async (url) => ({ data: answers[url] }) } }, directives: { tooltip: { mounted: showTooltip, updated: showTooltip } } } });
  useCoreDisplayStore().modals.agents.showDeploy = true;
  await flushPromises();
  await wrapper.find("select").setValue(ability.ability_id);
  await flushPromises();
});
afterEach(() => wrapper.unmount());

const chooseSystem = (name) => wrapper.findAll(".platform").find((box) => box.text().toLowerCase().includes(name)).trigger("click");
const findField = (name) => wrapper.findAll(".field.is-horizontal").find((field) => field.find("label").text() === name);
// What a person can read about a field: beside it, in it while it is empty, or when the mouse is on it
function readHint(name) {
  const field = findField(name);
  const about = field.findAll("input, label, [data-tooltip], [title]").filter((element) => !element.element.closest("a")).flatMap(({ element }) => ["data-tooltip", "title", "placeholder"].map((attribute) => element.getAttribute(attribute)));
  return [...about, field.text().replace(name, "")].filter(Boolean).join(" ").trim();
}
// 386 with the words "Linux and Windows" beside it says where it works
const LIMITED = /\b386\b[^.;]*\blinux\b[^.;]*\bwindows\b/i;
const offers = (hint) => (hint.match(/\b(386|x86|x64|i386|amd64|arm64|arm|aarch64|wasm|mips\w*|ppc\w*|riscv\w*|s390x|loong64)\b/gi) ?? []).filter((word) => word !== "386" || !LIMITED.test(hint));

test.each(SYSTEMS)("the examples for the architecture work on %s", async (system) => {
  await chooseSystem(NAMES[system]);
  const hint = readHint(FIELD);
  expect(hint).toMatch(/amd64/);
  expect(hint).toMatch(/arm64/);
  if (system !== "darwin") expect(hint).toMatch(/\b386\b/);
  expect(offers(hint).filter((word) => !BUILDS[system].includes(word))).toEqual([]);
});

test("with all systems the hint says where 386 works", async () => {
  await chooseSystem("linux");
  await chooseSystem("all");
  const hint = readHint(FIELD);
  expect(hint).toMatch(/amd64/);
  expect(hint).toMatch(LIMITED);
});

test("another field has no hint about the architecture", async () => {
  await chooseSystem("linux");
  expect(readHint("app.contact.http")).toBe("");
});

test("the field with the hint still changes the command and can be reset", async () => {
  await chooseSystem("linux");
  await findField(FIELD).find("input").setValue("arm64");
  expect(wrapper.find("pre").text()).toBe("get linux arm64 http://127.0.0.1:8888");
  await findField(FIELD).find("a.button").trigger("click");
  expect(wrapper.find("pre").text()).toBe("get linux amd64 http://127.0.0.1:8888");
});
