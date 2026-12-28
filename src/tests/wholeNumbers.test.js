import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";

import { explore, fileOf, isChange, prepare, views } from "./explore";

// What a person saves is what they get back. Caldera keeps whole numbers only and cuts 1.5 down to 1 without a word, so a page
// has to refuse such a number. The test finds the pages, their windows and the fields for numbers itself.
vi.mock("bulma-toast", () => ({ toast: () => {} }));
beforeAll(prepare);

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const SENDS = /^(save|create|start|update|add|submit)/i;
// No setting has it, so it can only come from the field
const BROKEN = 1.5;
const holds = (value) => value === BROKEN || value === String(BROKEN) || (value !== null && typeof value === "object" && Object.values(value).some(holds));

const sources = import.meta.glob("../{views,components}/**/*.vue", { query: "?raw", import: "default", eager: true });
const withNumber = Object.keys(sources).filter((file) => /type="number"/.test(sources[file])).map((file) => file.replace("..", ""));
const seen = new Set();
const parts = new Set();
const judged = new Set();
test.each(Object.keys(views))("%s sends no broken number", async (file) => {
  const faulty = new Set();
  const known = new Set();
  let bodies = [];
  const refuse = (method, url, body) => {
    if (!isChange(method, url)) return undefined;
    bodies.push(JSON.parse(JSON.stringify(body ?? null)));
    return new Error("refused");
  };
  const look = async () => {
    for (const field of document.body.querySelectorAll("input[type=number]:not(:disabled)")) {
      // A window that is closed has its fields already, but nobody can write in them
      if (field.closest(".modal:not(.is-active)")) continue;
      const place = field.closest(".modal.is-active") ?? field.closest("form") ?? document.body;
      const buttons = [...place.querySelectorAll("button:not(:disabled)")].reverse().filter((other) => SENDS.test(other.textContent.trim()));
      const name = `${nameOf(fileOf(field) ?? file)}: ${[...place.querySelectorAll("input[type=number]")].indexOf(field)}`;
      if (known.has(name) || !buttons.length) continue;
      parts.add(fileOf(field) ?? file);
      const before = field.value;
      const write = async (value) => {
        vi.setSystemTime(Date.now() + 1);
        field.value = value;
        field.dispatchEvent(new Event("input", { bubbles: true }));
        await flushPromises();
      };
      const send = async (button, value) => {
        bodies = [];
        await write(value);
        button.click();
        await flushPromises();
        return bodies;
      };
      // Only a button that sends a whole number says something about a broken one
      let sends;
      for (const button of buttons) if (!sends && (await send(button, before || "2")).length) sends = button;
      if (!sends) continue;
      known.add(name);
      seen.add(name);
      judged.add(fileOf(field) ?? file);
      if ((await send(sends, String(BROKEN))).some(holds)) faulty.add(name);
      if (field.isConnected) await write(before);
    }
  };
  for (const isFromTheEnd of [false, true]) await explore(views[file], look, undefined, { refuse, isFilledIn: true, isFromTheEnd });
  expect([...faulty]).toEqual([]);
}, 300000);

test("the fields for numbers were found", () => {
  // ConfigModal has four and DetailsModal three. Lower it only with a reason.
  expect(seen.size).toBeGreaterThanOrEqual(7);
  expect(withNumber.filter((file) => ![...parts].some((part) => part.endsWith(file)))).toEqual([]);
  expect([...parts].filter((part) => !judged.has(part))).toEqual([]);
});
