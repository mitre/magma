import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { axe, toHaveNoViolations } from "jest-axe";
import { vi } from "vitest";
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

test("each chosen file is asked for by its own name", async () => {
  const folder = "/tmp/exfil/a/op/";
  const files = { a: { op: Object.fromEntries(names.map(([, name]) => [name, folder + name])) } };
  const $api = { get: vi.fn(async () => ({ data: [] })), post: vi.fn(async () => ({ data: files })) };
  const asked = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () { asked.push(new URL(this.href)); });
  const page = mount(ExfilledFilesView, {
    global: { plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })], provide: { $api }, stubs: { "font-awesome-icon": true } },
  });
  await flushPromises();
  await page.findAll("button").find((button) => button.text().includes("All Files")).trigger("click");
  await page.findAll("button").find((button) => button.text() === "Download").trigger("click");
  click.mockRestore();
  page.unmount();
  const read = asked.map((address) => [...Buffer.from(address.searchParams.get("file"), "base64")]);
  expect(read).toEqual(names.map(([, , bytes]) => [...Buffer.from(folder), ...bytes]));
});

// btoa() fails for a character above U+00FF
test("only one place turns a text into base64", () => {
  const files = import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**"], { query: "?raw", import: "default", eager: true });
  const places = Object.entries(files).filter(([, source]) => /\bbtoa\b/.test(source)).map(([file]) => file);
  expect(places).toEqual(["../utils/utils.js"]);
});
