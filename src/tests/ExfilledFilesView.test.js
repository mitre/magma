import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { axe, toHaveNoViolations } from "jest-axe";
import { vi } from "vitest";
import { useCoreStore } from "../stores/coreStore";
import ExfilledFilesView from "../views/ExfilledFilesView.vue";

expect.extend(toHaveNoViolations);
const wrapper = mount(ExfilledFilesView);
test("ExfilledFilesView should have no accessibility violations", async () => {
  const results = await axe(wrapper.element, {
    // Set axe rules: https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md
    rules: {
      region: { enabled: false },
    },
  });
  expect(results).toHaveNoViolations();
});

// The server sends the name of a file as Python reads it from the disk: as UTF-8, and each byte that is not UTF-8 as one
// character from U+DC80 to U+DCFF
const readName = (bytes) => bytes.map((byte) => String.fromCharCode(byte < 0x80 ? byte : 0xdc00 + byte)).join("");
const everyByte = Array.from({ length: 0xff }, (_, index) => index + 1);
const names = [
  ["plain", "report.txt", [...Buffer.from("report.txt")]],
  ["accents", "Übersicht é.txt", [...Buffer.from("Übersicht é.txt")]],
  ["another script and a picture", "報告 😀.txt", [...Buffer.from("報告 😀.txt")]],
  // "+", "/" and "=" have a meaning of their own in an address
  ["signs of an address", "a?>~b&c=d#e", [...Buffer.from("a?>~b&c=d#e")]],
  ["every byte", readName(everyByte), everyByte],
];

let page, server, asked;
const button = (text) => page.findAll("button").find((found) => found.text().includes(text));
async function open(files) {
  server = { get: vi.fn(async (url) => ({ data: url === "/api/v2/exfil_files" ? files : [] })) };
  page = mount(ExfilledFilesView, {
    global: { plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })], provide: { $api: server }, stubs: { "font-awesome-icon": true } },
  });
  await flushPromises();
}
// The addresses that the page asks for: the names in them as bytes, and the name that the file gets
async function download() {
  asked = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () { asked.push(this); });
  await button("Download").trigger("click");
  click.mockRestore();
  return asked.map(({ pathname, download }) => {
    const [, address] = pathname.split("/api/v2/exfil_files/");
    return [[...address.matchAll(/%(..)|(.)/g)].map(([, code, letter]) => (code ? parseInt(code, 16) : letter.charCodeAt(0))), download];
  });
}
afterEach(() => page?.unmount());

test("each chosen file is asked for by its own name", async () => {
  await open({ [names[1][1]]: { "op/a b": Object.fromEntries(names.map(([, name], index) => [name, `/tmp/exfil/${index}`])) } });
  await button("All Files").trigger("click");
  const folder = [...names[1][2], ...Buffer.from("/op/a b/")];
  expect(await download()).toEqual(names.map(([, name, bytes]) => [[...folder, ...bytes], name]));
});

test("the folder of the files is shown, also when the menu asks for the settings after the page", async () => {
  const answers = [];
  server = { get: vi.fn((url) => (url === "/api/v2/config/main" ? new Promise((resolve) => answers.push(() => resolve({ data: { exfil_dir: "/x/files" } }))) : Promise.resolve({ data: [] }))) };
  page = mount(ExfilledFilesView, { global: { plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })], provide: { $api: server }, stubs: { "font-awesome-icon": true } } });
  await flushPromises();
  useCoreStore().getMainConfig(server);
  expect(answers.length).toBe(2);
  for (const answer of answers) {
    answer();
    await flushPromises();
  }
  expect(page.text()).toContain("stored on the server at /x/files");
  expect(page.text()).toContain("(/x/files) is empty");
});

// FTP, DNS, Gist and Slack put the files of an agent beside the folders of its operations. "stray" was put there by somebody.
const everywhere = {
  one: { op: { a: "/x/one/op/a", b: "/x/one/op/b" }, "op/sub": { c: "/x/one/op/sub/c" }, d: "/x/one/d" },
  // Names that every object has already
  two: { e: "/x/two/e", ...JSON.parse('{ "__proto__": { "constructor": "/x/two/__proto__/constructor" } }') },
  stray: "/x/stray",
};
const everyFile = ["one/d", "one/op/a", "one/op/b", "one/op/sub/c", "two/__proto__/constructor", "two/e", "stray"].sort();
const read = (list) => list.map(([bytes]) => Buffer.from(bytes).toString()).sort();

test("a file is shown and downloaded wherever it lies", async () => {
  await open(everywhere);
  const labels = () => page.findAll("label").map((label) => label.text());
  await page.find(".root span.icon:last-child").trigger("click");
  // Nothing has to be opened to see it
  expect(labels()).toEqual(["stray"]);
  for (const folder of page.findAll(".root-child span.icon:last-child")) await folder.trigger("click");
  expect(labels().sort()).toEqual(everyFile.map((address) => address.split("/").at(-1)).sort());
  for (const box of page.findAll("input")) await box.setValue(true);
  expect(read(await download())).toEqual(everyFile);
});

test("the button for all files counts files, not folders", async () => {
  await open(everywhere);
  await page.find(".root span.icon:last-child").trigger("click");
  for (const folder of page.findAll(".root-child span.icon:last-child")) await folder.trigger("click");
  const boxes = page.findAll("input");
  expect(boxes).toHaveLength(everyFile.length);
  for (const box of boxes.slice(1)) await box.setValue(true);
  expect(button("All Files").text()).toMatch(/^Select/);
  await button("All Files").trigger("click");
  // Each file once
  expect(read(await download())).toEqual(everyFile);
  expect(button("All Files").text()).toMatch(/^Unselect/);
  await button("All Files").trigger("click");
  expect(button("Download").element.disabled).toBe(true);
});

test("without a file the page says that the folder is empty", async () => {
  await open({});
  expect(page.text()).toContain("is empty.");
  expect(page.findAll("button")).toEqual([]);
});

// btoa() fails for a character above U+00FF
test("no page turns a text into base64 by itself", () => {
  const files = Object.entries(import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**"], { query: "?raw", import: "default", eager: true }));
  // As many as today. Lower it only with a reason.
  expect(files.length).toBeGreaterThanOrEqual(115);
  expect(files.filter(([, source]) => /\bbtoa\b/.test(source)).map(([file]) => file)).toEqual([]);
});
