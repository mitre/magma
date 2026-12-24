import { flushPromises, mount } from "@vue/test-utils";
import { vi } from "vitest";

import { OUTPUT_TEXTS } from "@/utils/operationUtil";

// A part that shows the output of a command says whether it waits for it, could not get it, or the command printed nothing.
// It never shows the output of another command. The test finds the parts by the request for the output, or the function that sends it.
const codes = import.meta.glob("../components/**/*.vue", { eager: true, query: "?raw", import: "default" });
const components = import.meta.glob("../components/**/*.vue", { eager: true, import: "default" });
const parts = Object.keys(codes).filter((file) => /\/links\/.*\/result\b|\buseLinkOutput\(/.test(codes[file]));

const link = (id) => ({ id, output: "True", facts: [] });
const encode = (stdout, stderr = "") => ({ data: { result: btoa(JSON.stringify({ stdout, stderr })) } });

let requests;
function open(file) {
  requests = [];
  // Both parts also ask for the facts, which is no matter here
  const get = (url) => new Promise((resolve, reject) => { if (url.endsWith("/result")) requests.push({ url, resolve, reject }); });
  return mount(components[file], { props: { link: link("first"), isShown: true }, global: { provide: { $api: { get } } } });
}
const answer = async (index, ...output) => { requests[index].resolve(encode(...output)); await flushPromises(); };
const fail = async (index) => { requests[index].reject(new Error("no answer")); await flushPromises(); };
// What stands in place of the output and of the errors
const readPlaces = (wrapper) => wrapper.findAll("span.is-family-monospace").map((span) => span.text()).filter((text) => Object.values(OUTPUT_TEXTS).includes(text));

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

test("the parts are found", () => {
  // As many as today. Lower it only with a reason.
  expect(parts.length).toBeGreaterThanOrEqual(2);
  expect(new Set(Object.values(OUTPUT_TEXTS)).size).toBe(Object.keys(OUTPUT_TEXTS).length);
});

describe.each(parts)("%s", (file) => {
  test("says that the output is loading, and then that there is none", async () => {
    const wrapper = open(file);
    await flushPromises();
    expect(readPlaces(wrapper)).toEqual([OUTPUT_TEXTS.loading, OUTPUT_TEXTS.loading]);
    await answer(0, "");
    expect(readPlaces(wrapper)).toEqual([OUTPUT_TEXTS[""], OUTPUT_TEXTS[""]]);
  });

  test("says that the output could not be loaded", async () => {
    const wrapper = open(file);
    await fail(0);
    expect(readPlaces(wrapper)).toEqual([OUTPUT_TEXTS.failed, OUTPUT_TEXTS.failed]);
  });

  test("shows the output", async () => {
    const wrapper = open(file);
    await answer(0, "the output", "the errors");
    expect(wrapper.findAll("pre").map((pre) => pre.text())).toEqual(["the output", "the errors"]);
    expect(readPlaces(wrapper)).toEqual([]);
  });

  test("shows nothing of the command before, also when its answer comes late", async () => {
    const wrapper = open(file);
    await wrapper.setProps({ link: link("second") });
    await answer(0, "of the first command");
    expect(readPlaces(wrapper)).toEqual([OUTPUT_TEXTS.loading, OUTPUT_TEXTS.loading]);
    await answer(1, "of the second command");
    expect(wrapper.get("pre").text()).toBe("of the second command");
    await wrapper.setProps({ link: link("third") });
    expect(wrapper.text()).not.toContain("of the second command");
    await fail(2);
    expect(wrapper.text()).not.toContain("of the second command");
  });
});

// One is there for each line of the list, and each change of a line brings a new object for it
test("the small window of a line asks for the output once", async () => {
  const wrapper = open("../components/operations/OutputPopup.vue");
  await answer(0, "the output");
  await wrapper.setProps({ link: link("first") });
  expect(requests).toHaveLength(1);
  expect(wrapper.get("pre").text()).toBe("the output");
});
