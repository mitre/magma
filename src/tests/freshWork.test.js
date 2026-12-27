import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import * as echarts from "echarts";
import { getActivePinia } from "pinia";
import { h } from "vue";
import { vi } from "vitest";

import { addChanges, makeChanges } from "./changesServer";
import operationAnswer from "./fixtures/operationAnswer.json";
import AbilitiesView from "../views/AbilitiesView.vue";
import AdversariesView from "../views/AdversariesView.vue";
import AgentsView from "../views/AgentsView.vue";
import ExfilledFilesView from "../views/ExfilledFilesView.vue";
import FactSourcesView from "../views/FactSourcesView.vue";
import HomeView from "../views/HomeView.vue";
import OperationsView from "../views/OperationsView.vue";
import SchedulesView from "../views/SchedulesView.vue";
import SettingsView from "../views/SettingsView.vue";
import { useAbilityStore } from "../stores/abilityStore";
import { useAdversaryStore } from "../stores/adversaryStore";
import { useAuthStore } from "../stores/authStore";
import { useOperationStore } from "../stores/operationStore";

const messages = [];
vi.mock("bulma-toast", () => ({ toast: ({ message }) => messages.push(message.textContent ?? message) }));
vi.mock("echarts", () => ({ init: vi.fn() }));

// Two people work on one server. What one of them saves or deletes shows up for the other one, but never takes away what that
// one has typed, chosen or saved.

const ability = (id, name = id) => ({
  ability_id: id, name, description: "", tactic: "discovery", technique_id: "T1", technique_name: "One", plugin: "", requirements: [],
  executors: [{ platform: "linux", name: "sh", command: "ls", cleanup: [], parsers: [], payloads: [] }],
});
const profile = (id, steps, name = id) => ({ adversary_id: id, name, description: "A profile", objective: "o-1", tags: [], plugin: "", atomic_ordering: steps });
const source = (id, value = "UTC") => ({ id, name: id, facts: [{ trait: "demo.zone", value, score: 1 }], rules: [], relationships: [] });
const agent = (paw) => ({ paw, host: "h", group: "red", platform: "linux", executors: ["sh"], display_name: paw, last_seen: "2026-12-22T12:00:00Z", status: "alive", trusted: true });

// `gate` can hold an answer back that was made already
let server, sent, answers, gate, wrapper, changes;
// A server that tells an open page of operations or agents what is new, and one that does not know such a question
const servers = [["on a server that tells what is new", true], ["on a server without live updates", false]];
const listOf = (url) => ({
  "/api/v2/abilities": "abilities", "/api/v2/adversaries": "adversaries", "/api/v2/agents": "agents", "/api/v2/sources": "sources", "/api/v2/operations": "operations",
  "/api/v2/objectives": "objectives", "/api/v2/planners": "planners", "/api/v2/obfuscators": "obfuscators", "/api/v2/config/main": "settings", "/api/v2/config/agents": "agentConfig",
  "/api/v2/schedules": "schedules", "/api/v2/exfil_files": "files",
}[url]);

beforeEach(() => {
  server = {
    abilities: [ability("a-1"), ability("a-2")],
    adversaries: [profile("p-1", ["a-1", "a-2"]), profile("p-2", ["a-2"])],
    agents: [agent("one"), agent("two")],
    sources: [source("basic"), source("mine")],
    operations: [{ ...operationAnswer, state: "running" }],
    objectives: [{ id: "o-1", name: "Goal", goals: [] }],
    planners: [{ id: "atomic", name: "atomic" }, { id: "batch", name: "batch" }],
    obfuscators: [{ name: "plain-text" }],
    schedules: [],
    settings: { app_name: "First", reports_dir: "/tmp", plugins: [] },
    agentConfig: { sleep_min: 30, sleep_max: 60, watchdog: 0, untrusted_timer: 90, implant_name: "splunkd", bootstrap_abilities: [], deadman_abilities: [], deployments: ["a-1"] },
  };
  sent = [];
  answers = {};
  gate = async () => {};
  messages.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

const send = (method) => async (url, body) => {
  sent.push({ method, url, body: structuredClone(JSON.parse(JSON.stringify(body ?? null))) });
  if (answers[method]) return answers[method](url, body);
  return { status: 200, data: { ...body } };
};
const findOperation = (url) => server.operations.find(({ id }) => url === `/api/v2/operations/${id}`);
// The stores outlive a page: somebody who goes from page to page has the same `pinia`
async function open(view, before = () => {}, isLive = true, pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false })) {
  changes = isLive ? makeChanges() : undefined;
  const $api = {
    get: async (url) => {
      const data = structuredClone(server[listOf(url)] ?? findOperation(url) ?? []);
      await gate();
      return { data };
    },
    ...Object.fromEntries(["post", "put", "patch", "delete"].map((method) => [method, send(method)])),
  };
  before();
  wrapper = mount({ render: () => h("div", h(view)) }, {
    attachTo: document.body,
    global: { plugins: [pinia], provide: { $api: addChanges($api, changes) }, stubs: { "font-awesome-icon": true, "v-network-graph": true }, directives: { tooltip: {} } },
  });
  await flushPromises();
}
// The other person has done something, and this one comes back to the window
async function comeBack() {
  changes?.tellAll({ operations: server.operations, agents: server.agents });
  window.dispatchEvent(new Event("focus"));
  await flushPromises();
}
const find = (text, parent = document.body) => [...parent.querySelectorAll("button, a, option")].find((element) => [element.textContent.trim(), element.getAttribute("aria-label")].includes(text));
const shown = () => [...document.body.querySelectorAll(".modal.is-active")].at(-1);
async function click(element) {
  // Vue ignores an event on its way up that is not newer than the part
  await new Promise((resolve) => { setTimeout(resolve, 2); });
  element.click();
  await flushPromises();
}
async function type(field, text) {
  field.value = text;
  field.dispatchEvent(new Event(field.matches("select") ? "change" : "input", { bubbles: true }));
  await flushPromises();
}
const refused = () => { throw Object.assign(new Error("refused"), { response: { status: 400, data: { error: "Not like this" } } }); };

describe("a profile", () => {
  const steps = () => [...document.body.querySelectorAll(".step-name")].map((name) => name.textContent.trim());
  const choose = async (id) => {
    useAdversaryStore().selectAdversary(useAdversaryStore().adversaries.find(({ adversary_id }) => adversary_id === id));
    await flushPromises();
  };

  test("keeps the step of an ability that is no longer there, and saves it", async () => {
    await open(AdversariesView);
    await choose("p-1");
    server.abilities = [ability("a-2")];
    await comeBack();
    expect(steps()).toEqual(["Undefined Ability", "a-2"]);
    await type(document.querySelector("#profile-objective"), "o-1");
    useAdversaryStore().selectedAdversary.name = "Mine";
    await useAdversaryStore().saveSelectedAdversary({ patch: send("patch") });
    expect(sent.at(-1).body.atomic_ordering).toEqual(["a-1", "a-2"]);
  });

  test("shows what somebody else has saved, as long as nothing is changed here", async () => {
    await open(AdversariesView);
    await choose("p-1");
    server.adversaries = [profile("p-1", ["a-2"], "Changed"), profile("p-2", ["a-2"])];
    await comeBack();
    expect(steps()).toEqual(["a-2"]);
    expect(useAdversaryStore().selectedAdversary.name).toBe("Changed");
    expect(useAdversaryStore().hasUnsavedChanges).toBe(false);
  });

  test("with changes stays as it is, also when somebody else has deleted it", async () => {
    await open(AdversariesView);
    await choose("p-1");
    useAdversaryStore().selectedAdversaryRows.pop();
    server.adversaries = [profile("p-2", ["a-2"])];
    await comeBack();
    expect(steps()).toEqual(["a-1"]);
    expect(useAdversaryStore().hasUnsavedChanges).toBe(true);
  });

  const importFile = async (text) => {
    const input = document.body.querySelector("input[type=file]");
    Object.defineProperty(input, "files", { value: [new File([text], "a.yml")] });
    input.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(find("Import", shown()).disabled).toBe(false));
    await click(find("Import", shown()));
  };
  const typeInOpenOne = async () => {
    await click(find("Edit name and description"));
    await type(document.body.querySelector("[aria-label='Adversary name']"), "Typed");
    await click(find("Remove step 1, a-1"));
  };
  const makeNew = [["New Profile", () => {}], ["Import", () => importFile("name: Other\natomic_ordering:\n- a-1\n")]]
    .flatMap(([opener, goOn]) => ["p-1", "p-2"].map((opened) => [opener, opened, goOn]));

  test.each(makeNew)("still has the typed text after %s, while %s is open", async (opener, opened, goOn) => {
    answers.post = async (url, body) => {
      server.adversaries.push({ ...profile("new", []), ...JSON.parse(JSON.stringify(body)) });
      return { status: 200, data: structuredClone(server.adversaries.at(-1)) };
    };
    await open(AdversariesView);
    await choose("p-1");
    await typeInOpenOne();
    if (opened !== "p-1") await choose(opened);
    await click(find(opener));
    await goOn();
    expect(useAdversaryStore().selectedAdversary.adversary_id).toBe("new");
    expect(document.body.textContent).not.toContain("Not saved yet");
    await choose("p-1");
    expect(useAdversaryStore().selectedAdversary.name).toBe("Typed");
    expect(steps()).toEqual(["a-2"]);
    expect(document.body.textContent).toContain("Not saved yet");
  });

  test.each([
    ...makeNew.map(([opener, opened, goOn]) => [opener, opened, opener, goOn]),
    ["Import of a file with its id, after somebody else has deleted it", "p-1", "Import", () => {
      server.adversaries.shift();
      return comeBack().then(() => importFile("id: p-1\nname: Other\natomic_ordering:\n- a-1\n"));
    }],
  ])("still has the typed text when the server refuses %s, while %s is open", async (what, opened, opener, goOn) => {
    answers.post = refused;
    await open(AdversariesView);
    await choose("p-1");
    await typeInOpenOne();
    if (opened !== "p-1") await choose(opened);
    await click(find(opener));
    await goOn();
    expect(sent.at(-1).method).toBe("post");
    expect(document.body.textContent + messages).toContain("Not like this");
    expect(useAdversaryStore().selectedAdversary.adversary_id).toBe(opened);
    if (opened !== "p-1") await choose("p-1");
    expect(useAdversaryStore().selectedAdversary).toMatchObject({ adversary_id: "p-1", name: "Typed" });
    expect(steps()).toEqual(["a-2"]);
    expect(document.body.textContent).toContain("Not saved yet");
  });

  test.each(["p-1", "p-2"])("that is imported does not get the typed text of a deleted one with its id, while %s is open", async (opened) => {
    answers.post = async (url, body) => {
      server.adversaries.push({ ...profile("", []), ...JSON.parse(JSON.stringify(body)) });
      return { status: 200, data: structuredClone(server.adversaries.at(-1)) };
    };
    await open(AdversariesView);
    await choose("p-1");
    await typeInOpenOne();
    await choose(opened);
    server.adversaries = [profile("p-2", ["a-2"])];
    await click(find("Import"));
    await comeBack();
    await importFile("id: p-1\nname: Imported\natomic_ordering:\n- a-1\n");
    expect(server.adversaries.at(-1)).toMatchObject({ adversary_id: "p-1", name: "Imported" });
    expect(useAdversaryStore().selectedAdversary).toMatchObject({ adversary_id: "p-1", name: "Imported" });
    expect(steps()).toEqual(["a-1"]);
    expect(document.body.textContent).not.toContain("Not saved yet");
  });

  // The rows would change places under the mouse
  test("waits with the news while a step is dragged", async () => {
    await open(AdversariesView);
    await choose("p-1");
    const drag = async (name) => {
      const event = Object.assign(new Event(name, { bubbles: true }), { dataTransfer: { setData: () => {} } });
      document.body.querySelector("td.drag").dispatchEvent(event);
      await flushPromises();
    };
    await drag("dragstart");
    server.adversaries = [profile("p-1", ["a-2"], "Changed")];
    await comeBack();
    expect(steps()).toEqual(["a-1", "a-2"]);
    await drag("dragend");
    expect(steps()).toEqual(["a-2"]);
  });

  test("waits with the news until the form of a step is closed", async () => {
    server.abilities[0].executors[0].command = "ls #{dir.path}";
    await open(AdversariesView);
    await choose("p-1");
    await click(document.body.querySelector(".step-name").closest("tr").querySelector("[aria-label^=Edit], .step-name"));
    const field = document.body.querySelector("[aria-labelledby=step-form-title] .use-values input");
    await type(field, "/etc");
    server.adversaries = [profile("p-1", ["a-2"], "Changed")];
    await comeBack();
    expect(field.isConnected && field.value).toBe("/etc");
    await click(find("Done", field.closest(".modal")));
    expect(steps()).toEqual(["a-1", "a-2"]);
    expect(JSON.stringify(useAdversaryStore().editedProfile)).toContain("/etc");
  });
});

describe("a fact source", () => {
  const list = () => document.body.querySelector("select");
  const values = () => [...document.body.querySelectorAll("tbody tr")].map((row) => row.textContent + [...row.querySelectorAll("input")].map(({ value }) => value)).join();

  test("follows the server until somebody types in it", async () => {
    await open(FactSourcesView);
    await type(list(), "mine");
    server.sources = [source("basic"), source("mine", "CET")];
    await comeBack();
    expect(values()).toContain("CET");
    await click(document.body.querySelector("tbody button"));
    await type([...document.body.querySelectorAll("tbody input")].find(({ value }) => value === "CET"), "Mars");
    server.sources = [source("basic")];
    await comeBack();
    expect(values()).toContain("Mars");
  });

  test("still has the typed text after a look at another source", async () => {
    await open(FactSourcesView);
    await type(list(), "mine");
    await click(document.body.querySelector("tbody button"));
    await type([...document.body.querySelectorAll("tbody input")].find(({ value }) => value === "UTC"), "Mars");
    await type(list(), "basic");
    expect(values()).not.toContain("Mars");
    await comeBack();
    await type(list(), "mine");
    expect(values()).toContain("Mars");
  });

  const makeNew = ["New Source", "Duplicate Source"];
  const typeInMine = async () => {
    await type(list(), "mine");
    await click(document.body.querySelector("tbody button"));
    await type([...document.body.querySelectorAll("tbody input")].find(({ value }) => value === "UTC"), "Mars");
  };
  const expectTyped = async () => {
    await type(list(), "basic");
    expect(values()).not.toContain("Mars");
    await type(list(), "mine");
    expect(values()).toContain("Mars");
    expect(server.sources.find(({ id }) => id === "mine").facts[0].value).toBe("UTC");
  };

  // Each button is pressed on a page of its own
  test("every button that makes a new one is in the tests below", async () => {
    const found = [];
    const readButtons = async () => {
      await open(FactSourcesView);
      await type(list(), "mine");
      return [...document.body.querySelectorAll("button")];
    };
    const { length } = await readButtons();
    for (let index = 0; index < length; index += 1) {
      wrapper.unmount();
      sent = [];
      const button = (await readButtons())[index];
      const label = button.textContent.trim();
      await click(button);
      if (sent.some(({ method }) => method === "post")) found.push(label);
    }
    expect(found.sort()).toEqual([...makeNew].sort());
  });

  describe.each(makeNew.flatMap((opener) => ["mine", "basic"].map((opened) => [opener, opened])))("still has the typed text after %s, while %s is open,", (opener, opened) => {
    beforeEach(async () => {
      await open(FactSourcesView);
      await typeInMine();
      if (opened !== "mine") await type(list(), opened);
    });

    test("and the new one is there", async () => {
      answers.post = async (url, body) => {
        server.sources.push({ facts: [], rules: [], relationships: [], ...JSON.parse(JSON.stringify(body)), id: "new" });
        return { status: 200, data: structuredClone(server.sources.at(-1)) };
      };
      await click(find(opener));
      expect(list().value).toBe("new");
      await expectTyped();
    });

    test("and the server has refused it", async () => {
      answers.post = refused;
      await click(find(opener));
      expect(sent.at(-1).method).toBe("post");
      expect(messages.at(-1)).toContain("Not like this");
      expect(list().value).toBe(opened);
      expect(values().includes("Mars")).toBe(opened === "mine");
      await expectTyped();
    });
  });
});

describe.each(servers)("the window for a new operation, %s,", (where, isLive) => {
  const field = (label) => [...shown().querySelectorAll(".field")].find((part) => part.querySelector("label")?.textContent.trim() === label).querySelector("select, input");

  test.each([["an operation", OperationsView, "New Operation", "Operation Name", "Start"], ["a schedule", SchedulesView, "Create Schedule", "Task Name", "Create"]])("for %s keeps every choice", async (what, view, opener, name, start) => {
    await open(view, undefined, isLive);
    await click([...document.body.querySelectorAll("button")].find((button) => /^(new|create)/i.test(button.textContent.trim())));
    expect(field("Fact Source").selectedOptions[0].textContent.trim()).toBe("basic");
    expect(field("Planner").selectedOptions[0].textContent.trim()).toBe("atomic");
    await type(field(name), "Mine");
    if (what === "a schedule") await type(field("Schedule"), "0 1 * * *");
    for (const [label, text] of [["Adversary", "p-2"], ["Fact Source", "mine"], ["Planner", "batch"]]) {
      await type(field(label), [...field(label).options].find((option) => option.textContent.trim() === text).value);
    }
    server.adversaries = [profile("p-2", [], "p-2 renamed"), profile("p-3", [])];
    server.sources = [source("mine", "CET"), source("new")];
    await comeBack();
    expect(field(name).value).toBe("Mine");
    expect(["Adversary", "Fact Source", "Planner"].map((label) => field(label).selectedOptions[0]?.textContent.trim())).toEqual(["p-2 renamed", "mine", "batch"]);
    // The server would take another profile or source without a word
    server.adversaries = [];
    server.sources = [source("basic")];
    await comeBack();
    await click(find(start, shown()));
    expect(sent).toEqual([]);
    expect(document.body.textContent + messages).toContain("The chosen adversary profile and the chosen fact source cannot be found any more.");
  });
});

test.each(servers)("a command that is written for an agent waits while the list does not have this agent, and goes to no other one, %s", async (where, isLive) => {
  await open(OperationsView, () => { useOperationStore().selectedOperationID = operationAnswer.id; }, isLive);
  await click(find("Potential Link"));
  await click(shown().querySelector(".ability"));
  server.agents = [agent("two")];
  server.abilities = [];
  await comeBack();
  await click(find("Add 1 Potential Link", shown()));
  expect(sent).toEqual([]);
  expect(shown().textContent).toContain("The chosen agent is gone");
  server.agents.push(agent("one"));
  await comeBack();
  await click(find("Add 1 Potential Link", shown()));
  expect(sent[0].body).toMatchObject({ paw: "one", executor: { name: "sh", platform: "linux", command: "ls" } });
});

test("the choices for the steps of an operation stay with this operation", async () => {
  const other = { ...operationAnswer, id: "other", name: "Other" };
  server.operations.push(other);
  await open(OperationsView, () => { useOperationStore().selectedOperationID = operationAnswer.id; });
  const rows = () => document.body.querySelectorAll("#link-table tbody tr").length;
  const all = rows();
  await click(document.body.querySelector(".filter-bar [aria-expanded]"));
  await click(document.body.querySelector(".filter-bar input[type=checkbox]"));
  expect(rows()).toBeLessThan(all);
  await type(document.body.querySelector(".operations-header select"), "other");
  expect(rows()).toBe(all);
});

test.each(servers)("an operation that somebody else has deleted stays on the page until it is left, %s", async (where, isLive) => {
  await open(OperationsView, () => { useOperationStore().selectedOperationID = operationAnswer.id; }, isLive);
  server.operations = [];
  await comeBack();
  expect(document.body.querySelector("#link-table")).not.toBeNull();
  const { operations, selectedOperationID } = useOperationStore();
  wrapper.unmount();
  await open(OperationsView, () => Object.assign(useOperationStore(), { operations, selectedOperationID }), isLive);
  expect(useOperationStore().selectedOperationID).toBe("");
  expect(document.body.querySelector("#link-table")).toBeNull();
});

// Leaving the page takes away only what is known to be deleted by then
test.each(servers)("an operation that somebody else deletes while the person is on another page is gone on the way back, %s", async (where, isLive) => {
  await open(OperationsView, () => { useOperationStore().selectedOperationID = operationAnswer.id; }, isLive);
  const pinia = getActivePinia();
  const goTo = async (view) => {
    wrapper.unmount();
    await open(view, undefined, isLive, pinia);
  };
  await goTo(AgentsView);
  await goTo(OperationsView);
  // Without a change by somebody else it is still the chosen one
  expect(useOperationStore().selectedOperationID).toBe(operationAnswer.id);
  expect(document.body.querySelector("#link-table")).not.toBeNull();
  await goTo(AgentsView);
  server.operations = [];
  await goTo(OperationsView);
  expect(useOperationStore().selectedOperationID).toBe("");
  expect(document.body.querySelector("#link-table")).toBeNull();
});

test("settings follow the server, except the ones that somebody has typed in", async () => {
  await open(SettingsView);
  const fields = () => [...document.body.querySelectorAll("input")].map(({ value }) => value);
  await type(document.body.querySelector("input"), "Mine");
  server.settings = { app_name: "Second", reports_dir: "/var", plugins: [] };
  await comeBack();
  expect(fields()).toEqual(["Mine", "/var"]);
  await click(find("Update"));
  server.settings.app_name = "Third";
  await comeBack();
  expect(fields()).toEqual(["Third", "/var"]);
});

test.each(servers)("the configuration of the agents keeps what is typed, also when the server refuses it, %s", async (where, isLive) => {
  await open(AgentsView, undefined, isLive);
  await click(find("Configuration"));
  const name = () => shown().querySelector("input[type=text]");
  await type(name(), "mine");
  server.agentConfig = { ...server.agentConfig, watchdog: 5, implant_name: "other" };
  await comeBack();
  expect([name().value, shown().querySelectorAll("input[type=number]")[2].value]).toEqual(["mine", "5"]);
  answers.patch = refused;
  await click(find("Save", shown()));
  expect(name().value).toBe("mine");
  expect(messages.at(-1)).toContain("Not like this");
  answers.patch = undefined;
  await click(find("Save", shown()));
  expect(shown()).toBeUndefined();
  expect(sent.at(-1).body).toMatchObject({ watchdog: 5, implant_name: "mine" });
  expect(sent.at(-1).body).not.toHaveProperty("deployments");
});

test("the form for a new ability keeps what is typed while the list behind it changes", async () => {
  await open(AdversariesView);
  useAdversaryStore().selectAdversary(server.adversaries[0]);
  await flushPromises();
  await click(find("Add Ability"));
  await click(find("Create an Ability", shown()));
  const field = [...document.body.querySelectorAll(".modal.is-active")].at(-1).querySelector("input[type=text], input:not([type])");
  await type(field, "Mine");
  server.abilities.push(ability("a-3"));
  await comeBack();
  expect(document.body.textContent).toContain("a-3");
  expect(field.isConnected && field.value).toBe("Mine");
});

test.each([
  ["to this window", () => window.dispatchEvent(new Event("focus"))],
  // The address of the browser has the focus
  ["to this tab", () => document.dispatchEvent(new Event("visibilitychange"))],
])("somebody who comes back %s sees what is new", async (what, back) => {
  await open(AbilitiesView);
  server.abilities.push(ability("a-3"));
  back();
  await flushPromises();
  expect(useAbilityStore().abilities).toHaveLength(3);
});

test("somebody who leaves and comes back while an answer is on its way gets a newer one", async () => {
  const waiting = [];
  await open(AbilitiesView);
  gate = () => new Promise((resolve) => { waiting.push(resolve); });
  await comeBack();
  server.abilities.push(ability("a-3"));
  await comeBack();
  expect(waiting).toHaveLength(1);
  window.dispatchEvent(new Event("blur"));
  await comeBack();
  waiting.reverse().forEach((resolve) => resolve());
  await flushPromises();
  expect(useAbilityStore().abilities.map(({ ability_id }) => ability_id)).toEqual(["a-1", "a-2", "a-3"]);
});

test("a page that was left asks for nothing", async () => {
  await open(AbilitiesView);
  gate = vi.fn();
  wrapper.unmount();
  await comeBack();
  document.dispatchEvent(new Event("visibilitychange"));
  expect(gate).not.toHaveBeenCalled();
});

test("the charts of the first page count what the server has now", async () => {
  const titles = [];
  echarts.init.mockImplementation(() => {
    const index = titles.push("") - 1;
    return { showLoading: vi.fn(), hideLoading: vi.fn(), resize: vi.fn(), setOption: ({ title }) => { titles[index] = title.text; } };
  });
  await open(HomeView);
  expect(titles).toEqual(["2 Agents", "1 Operation", "2 Abilities", "2 Adversaries"]);
  Object.assign(server, { agents: [agent("one")], operations: [], abilities: [ability("a-1")], adversaries: [] });
  await comeBack();
  expect(titles).toEqual(["1 Agent", "0 Operations", "1 Ability", "0 Adversaries"]);
});

test("the files from the agents are the ones of now, and a chosen one stays chosen", async () => {
  server.files = { "h-one": { op: { "a.txt": "/x/a.txt", "b.txt": "/x/b.txt" } } };
  await open(ExfilledFilesView);
  await click(document.body.querySelectorAll(".root span.icon")[1]);
  await click(document.body.querySelectorAll(".root-child span.icon")[1]);
  await click(document.body.querySelector(".agent-child input"));
  server.files = { "h-one": { op: { "a.txt": "/x/a.txt", "c.txt": "/x/c.txt" } } };
  await comeBack();
  expect([...document.body.querySelectorAll(".agent-child label")].map((label) => [label.textContent.trim(), label.querySelector("input").checked])).toEqual([["a.txt", true], ["c.txt", false]]);
});

test("deleting an ability that the list no longer has takes no other one away", async () => {
  await open(AbilitiesView);
  await useAbilityStore().deleteAbility({ delete: send("delete") }, "gone");
  expect(useAbilityStore().abilities.map(({ ability_id }) => ability_id)).toEqual(["a-1", "a-2"]);
});

test.each([["BLUE", true], ["RED", false]])("somebody of the team %s reads why agents can be missing: %s", async (team, isExplained) => {
  server.agents = [];
  await open(AgentsView, () => { useAuthStore().group = team; });
  const explains = (element) => element.textContent.includes('was started with the group "blue"');
  // The window has the same words, and is not open yet
  const page = document.body.cloneNode(true);
  page.querySelectorAll(".modal").forEach((window) => window.remove());
  expect(explains(page)).toBe(isExplained);
  expect(document.body.textContent).toContain("No deployed agents");
  await click(find("Deploy an agent"));
  expect(explains(shown())).toBe(isExplained);
});
