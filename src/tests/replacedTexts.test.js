import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { vi } from "vitest";
import { walk } from "vue/compiler-sfc";

import DeployModal from "../components/agents/DeployModal.vue";
import AddPotentialLinkModal from "../components/operations/AddPotentialLinkModal.vue";
import { isCall, isPlain, nameOf, readCodes, readScript } from "./findMarkup";

// A value that takes the place of a word in a text stays as it is. JavaScript reads "$$", "$&" and "$1" in it as something
// else, unless a function gives the value: text.replaceAll(word, () => value)
const values = ["a$$b", "$&", "$`x$'", "$1$0"];

// The second argument of each call, and whether it is a function or a text that never changes
const isSafe = (node) => /FunctionExpression$/.test(node.type) || isPlain(node);
function findReplaced(file, source) {
  const places = [];
  for (const code of readCodes(file, source)) {
    walk(readScript(code), {
      enter(node) {
        const given = isCall(node) && ["replace", "replaceAll"].includes(nameOf(node.callee.property)) && node.arguments[1];
        if (given) places.push({ name: `${file}: ${code.slice(node.start, node.end)}`, isSafe: isSafe(given) });
      },
    });
  }
  return places;
}

const files = Object.entries(
  import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**"], { query: "?raw", import: "default", eager: true })
);
const places = files.flatMap(([file, source]) => findReplaced(file, source));

test("a changing value is put into a text with a function", () => {
  // As many as today. Lower it only with a reason.
  expect(files.length).toBeGreaterThanOrEqual(92);
  expect(places.length).toBeGreaterThanOrEqual(21);
  expect(places.filter(({ isSafe }) => !isSafe).map(({ name }) => name)).toEqual([]);
});

const page = (template, script = "") => `<script setup>\n${script}\n</script>\n<template lang="pug">\n${template}\n</template>`;
// What somebody could add tomorrow
test.each([
  ["a name", "new.js", "text.replace('x', name)"],
  ["a property", "new.js", "text.replaceAll(/x/g, fact.value)"],
  ["a text with a value in it", "new.js", "text.replace('x', `<${name}>`)"],
  ["two texts", "new.js", "text.replace('x', 'a' + name)"],
  ["one of two values", "new.js", "text.replace('x', isNew ? '' : name)"],
  ["the answer of a function", "new.js", "text.replace('x', find(name))"],
  ["a text that may be missing", "new.js", "text?.replace('x', name)"],
  ["a call by its name", "new.js", "text['replace']('x', name)"],
  ["a component", "New.vue", page("p", "const show = (text) => text.replace('x', props.name);")],
  ["a template", "New.vue", page("p {{ text.replace('x', name) }}")],
  ["a button of a template", "New.vue", page("p(@click=\"text = text.replaceAll('x', name)\")")],
])("%s without a function is found", (_, file, source) => {
  expect(findReplaced(file, source).map(({ isSafe }) => isSafe)).toEqual([false]);
});

test.each([
  ["a function", "text.replace('x', () => name)"],
  ["a function with words", "text.replace(/x/g, function (all) { return all + name; })"],
  ["a short function with a block", "text.replaceAll('x', (all) => { return name; })"],
  ["nothing", "text.replace('x', '')"],
  ["a fixed text", "text.replace(/(a)/, '$1b')"],
  ["a fixed text in other quotes", "text.replace('x', `y`)"],
  ["one of two fixed texts", "text.replace('x', isNew ? 'y' : 'z')"],
  ["another address", "location.replace(address)"],
  ["another page", "router.replace({ name: page })"],
])("%s is accepted", (_, source) => {
  expect(findReplaced("new.js", source).filter(({ isSafe }) => !isSafe)).toEqual([]);
});

const open = (component, props, $api) => mount(component, {
  props,
  global: { plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })], provide: { $api }, stubs: { "font-awesome-icon": true } },
});

test("the command to deploy an agent has the values as they were written", async () => {
  const command = 'server="#{app.contact.http}"; go "#{app.contact.http}"';
  const answers = {
    abilities: [{ ability_id: "ab-1", name: "Agent", executors: [{ platform: "linux" }] }],
    agents: { deployments: ["ab-1"] },
    "ab-1": { abilities: [{ platform: "linux", executor: "sh", command, description: "", variations: [] }], app_config: { "app.contact.http": "" } },
  };
  const wrapper = open(DeployModal, {}, { get: vi.fn(async (url) => ({ data: structuredClone(answers[url.split("/").at(-1)] ?? []) })) });
  await flushPromises();
  wrapper.vm.modals.agents.showDeploy = true;
  await flushPromises();
  await wrapper.find("select").setValue("ab-1");
  await flushPromises();
  await wrapper.findAll(".platform").at(-1).trigger("click");
  for (const value of values) {
    await wrapper.find("input").setValue(value);
    expect(wrapper.find("pre").text()).toBe(command.replaceAll("#{app.contact.http}", () => value));
  }
});

test("a potential link has the values as they were written", async () => {
  const command = "echo #{demo.word} #{demo.word}";
  const answers = {
    agents: [{ paw: "a", display_name: "a", platform: "linux", executors: ["sh"] }],
    abilities: [{ ability_id: "ab-1", name: "Echo", executors: [{ name: "sh", platform: "linux", command }] }],
  };
  const $api = { get: vi.fn(async (url) => ({ data: structuredClone(answers[url.split("/").at(-1)] ?? []) })) };
  const facts = values.map((value) => ({ name: "demo.word", value, origin_type: "SEEDED" }));
  const wrapper = open(AddPotentialLinkModal, { active: true, operation: { source: { facts } } }, $api);
  await flushPromises();
  await wrapper.find(".ability").trigger("click");
  await flushPromises();
  for (const box of wrapper.findAll("input[type=checkbox]")) await box.setValue(true);
  await wrapper.find("button.is-primary").trigger("click");
  const [[links]] = wrapper.emitted("select");
  expect(links.map(({ executor }) => executor.command)).toEqual(values.map((value) => `echo ${value} ${value}`));
});
