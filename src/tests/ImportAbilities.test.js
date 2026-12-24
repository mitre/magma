import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { vi } from "vitest";

import AbilitiesView from "../views/AbilitiesView.vue";

const { messages } = vi.hoisted(() => ({ messages: [] }));
vi.mock("bulma-toast", () => ({ toast: ({ message }) => messages.push(message.textContent ?? message) }));

const ADDRESS = "/api/v2/abilities/upload";
const makeAbility = (name) => ({ ability_id: name, name, description: "", plugin: "", tactic: "discovery", technique_id: "T1", technique_name: "One", executors: [] });
const makeFile = (name = "two.yml", content = "- name: one\n- name: two\n") => new File([content], name);
const refuse = (status, data) => Object.assign(new Error("refused"), { response: { status, data }, request: {} });
const noAnswer = () => Object.assign(new Error("Network Error"), { request: {} });

let wrapper;
let $api;
// What the server has, and the requests that it has not answered yet
let abilities;
let waiting;
const importButton = () => wrapper.findAll(".modal.is-active footer button")[1];
const openWindow = () => wrapper.findAll("button").find((button) => button.text() === "Import").trigger("click");
const isOpen = () => wrapper.find("[aria-labelledby=import-abilities-title]").element.closest(".modal").matches(".is-active");
const alert = () => wrapper.find(".modal.is-active [role=alert]").text();
const names = () => wrapper.findAll(".ability strong").map((name) => name.text());
async function choose(file) {
  const input = wrapper.find(".modal.is-active input[type=file]").element;
  Object.defineProperty(input, "files", { configurable: true, value: file ? [file] : [] });
  Object.defineProperty(input, "value", { configurable: true, value: "", writable: true });
  input.dispatchEvent(new Event("change"));
  await flushPromises();
}
async function answer(result) {
  const { resolve, reject } = waiting.shift();
  if (result instanceof Error) reject(result);
  else {
    abilities.push(...result);
    resolve({ data: result });
  }
  await vi.waitFor(() => expect(importButton()?.classes("is-loading")).not.toBe(true));
}

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  messages.length = 0;
  abilities = [makeAbility("old")];
  waiting = [];
  $api = {
    get: vi.fn(async () => ({ data: structuredClone(abilities) })),
    post: vi.fn(() => new Promise((resolve, reject) => { waiting.push({ resolve, reject }); })),
  };
  wrapper = mount(AbilitiesView, { attachTo: document.body, global: { provide: { $api }, plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })] } });
  await flushPromises();
  await openWindow();
});
afterEach(() => {
  vi.restoreAllMocks();
  wrapper.unmount();
});

test("the button is off without a file", async () => {
  expect(importButton().element.disabled).toBe(true);
  await choose(null);
  expect(importButton().element.disabled).toBe(true);
  await choose(makeFile());
  expect(importButton().element.disabled).toBe(false);
  expect(wrapper.find(".file-name").text()).toBe("two.yml");
  // Nothing is chosen when somebody closes the list of files
  await choose(null);
  expect(importButton().element.disabled).toBe(false);
});

test("a file is sent as it is, in one request, and the list is read again", async () => {
  // The page does not read it, so it can be anything
  const file = makeFile("two.yml", new Uint8Array([0xff, 0x00, 0x3a]));
  await choose(file);
  await importButton().trigger("click");
  // Somebody else has made one, too
  abilities.push(makeAbility("other"));
  await answer(["one", "two"].map(makeAbility));
  expect($api.post).toHaveBeenCalledTimes(1);
  const [address, form] = $api.post.mock.calls[0];
  expect([address, [...form.keys()], form.get("file")]).toEqual([ADDRESS, ["file"], file]);
  expect(form.get("file").size).toBe(3);
  expect(isOpen()).toBe(false);
  expect(messages).toEqual(["2 abilities were imported."]);
  expect(names()).toEqual(["old", "other", "one", "two"]);
  await openWindow();
  expect(importButton().element.disabled).toBe(true);
});

const LONG = `Nothing is stored. Abilities with these ids exist already: ${Array.from({ length: 50 }, (_, index) => `ability-${index}`).join(", ")}`;
test.each([
  ["a refusal", refuse(400, { error: "Ability 2 of the file is refused" }), "two.yml was not imported. Ability 2 of the file is refused"],
  ["a long refusal", refuse(400, { error: LONG }), `two.yml was not imported. ${LONG}`],
  ["a file that is too large", refuse(413, { error: "The limit is 524288 bytes" }), "two.yml was not imported. The limit is 524288 bytes"],
  ["a login that has ended", refuse(401, "401: Unauthorized"), "two.yml was not imported. You are not logged in any more."],
  ["an error of the server", refuse(500, "500"), expect.stringMatching(/^It is not known whether two.yml was imported\. .+ The server answered with error 500\.$/)],
  ["no answer", noAnswer(), expect.stringMatching(/^It is not known whether two.yml was imported\. .+ The server does not answer\.$/)],
])("the window stays open and says why: %s", async (_, error, expected) => {
  await choose(makeFile());
  await importButton().trigger("click");
  abilities.push(makeAbility("other"));
  await answer(error);
  expect(isOpen()).toBe(true);
  expect(alert()).toEqual(expected);
  expect(messages).toEqual([]);
  expect(names()).toEqual(["old", "other"]);
  // The next try, with the same file or with another one
  await importButton().trigger("click");
  expect(alert()).toBe("");
  await answer(error);
  await choose(makeFile("three.yml"));
  expect(alert()).toBe("");
  await importButton().trigger("click");
  await answer(error);
  // Closed and opened again it is empty
  await wrapper.findAll(".modal.is-active footer button")[0].trigger("click");
  await openWindow();
  expect([alert(), importButton().element.disabled]).toEqual(["", true]);
  await choose(makeFile());
  await importButton().trigger("click");
  await answer([makeAbility("one")]);
  expect(isOpen()).toBe(false);
  expect(messages).toEqual(["1 ability was imported."]);
});

test("a file that cannot be read any more has to be chosen again", async () => {
  // As a browser does it when the file was deleted: the request fails without an answer, and only the whole file cannot be read
  const file = makeFile();
  vi.spyOn(FileReader.prototype, "readAsArrayBuffer").mockImplementation(function read(part) { part === file ? this.onerror() : this.onload(); });
  await choose(file);
  await importButton().trigger("click");
  await answer(noAnswer());
  expect(alert()).toMatch(/^It is not known whether two.yml was imported\. .+ The file cannot be read any more\. Choose it again\.$/);
});

test.each([
  ["and leaves it", async () => {}],
  ["and chooses another file", async () => {
    await openWindow();
    await choose(makeFile("other.yml"));
  }],
])("somebody closes the window while a file is on its way %s", async (_, goOn) => {
  for (const [result, message] of [
    [refuse(400, { error: "Reason" }), "two.yml was not imported. Reason"],
    // Too long for a message at the edge of the page, and it says so
    [refuse(400, { error: LONG }), expect.stringMatching(/^two.yml was not imported\. Nothing is stored.+…$/)],
    [[makeAbility("one")], "1 ability was imported."],
  ]) {
    if (!isOpen()) await openWindow();
    await choose(makeFile());
    await importButton().trigger("click");
    await wrapper.findAll(".modal.is-active footer button")[0].trigger("click");
    await goOn();
    const wasOpen = isOpen();
    await answer(result);
    await vi.waitFor(() => expect(messages).toEqual([message]));
    messages.length = 0;
    expect(isOpen()).toBe(wasOpen);
    if (wasOpen) expect([alert(), wrapper.find(".file-name").text()]).toEqual(["", "other.yml"]);
  }
});
