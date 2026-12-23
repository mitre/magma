import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";

import { explore, fileOf, isChange, prepare, views } from "./explore";

// What a form shows is what it saves. The test finds the pages, their forms and their boxes itself: the boxes with a tick,
// those of which one is chosen, and the fields and lists.
beforeAll(prepare);

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const partOf = (element, file) => nameOf(fileOf(element) ?? file);

// What a click has sent, as the server gets it
let sent = [];
const refuse = (method, url, body) => {
  if (!isChange(method, url)) return undefined;
  sent.push({ method, url, body: JSON.parse(JSON.stringify(body ?? {})) });
  return Object.assign(new Error("refused"), { response: { status: 400, data: { error: "refused" } } });
};
async function click(element) {
  // Vue ignores an event on its way up that is not newer than the part
  vi.setSystemTime(Date.now() + 1);
  element.click();
  await flushPromises();
}

// The fields that differ, each with its two values: { "task.state": ["running", "paused"] }
const isObject = (value) => value !== null && typeof value === "object";
function compare(one, other, path = "") {
  if (!isObject(one) || !isObject(other)) return one === other ? {} : { [path]: [one, other] };
  const names = [...new Set([...Object.keys(one), ...Object.keys(other)])];
  return Object.assign({}, ...names.map((name) => compare(one[name], other[name], path ? `${path}.${name}` : name)));
}

// The server works these out itself. An entry has to go when it is no longer needed.
const ofServer = ["ObjectiveForm: goals.0.achieved"];

// Sends each form, changes one box and sends it again. A yes or no that is sent only once is left to the server the other
// time, and the server can decide something else than the box shows.
const boxes = new Set();
const unsaid = new Set();
const idOf = (box) => box.id || box.closest("label")?.textContent || box.parentElement.textContent;
test.each(Object.keys(views))("%s sends what its boxes show", async (file) => {
  const here = new Set();
  const wrong = new Set();
  const onAction = async (repeat, element) => {
    const [first] = sent;
    if (!first) return;
    const form = element.closest(".modal, form, tr") ?? document.body;
    const findBoxes = () => [...form.querySelectorAll("input[type=checkbox], input[type=radio]")];
    for (const box of findBoxes()) {
      if (!box.isConnected || box.disabled || (box.type === "radio" && box.checked)) continue;
      const checked = findBoxes().filter((other) => other.checked);
      await click(box);
      const isChecked = box.checked;
      // The one that is chosen takes the place of another one
      if (box.type === "radio" && !(isChecked && findBoxes().filter((other) => other.checked).length === checked.length)) wrong.add(`${partOf(box, file)}: ${idOf(box)}`);
      sent = [];
      await repeat();
      for (const [name, values] of Object.entries(compare(first.body, sent[0]?.body ?? first.body))) {
        const field = `${partOf(element, file)}: ${name}`;
        boxes.add(field);
        if (box.type === "checkbox" && typeof values[1] === "boolean" && values[1] !== isChecked) wrong.add(field);
        if (values.includes(undefined) && values.some((value) => typeof value === "boolean")) here.add(field);
      }
      // As it was before
      if (box.type === "checkbox") await click(box);
      for (const other of checked) if (!other.checked) await click(other);
    }
  };
  // Also from the end, because a window has its last button there
  for (const isFromTheEnd of [false, true]) {
    sent = [];
    await explore(views[file], () => { sent = []; }, undefined, { refuse, onAction, isFilledIn: true, leavesBoxes: true, isFromTheEnd });
  }
  here.forEach((field) => unsaid.add(field));
  expect([...wrong]).toEqual([]);
  expect([...here].filter((field) => !ofServer.includes(field))).toEqual([]);
}, 300000);

// The server keeps one yes or no as a number, and another one as two words
const flip = (name, value) => {
  if (typeof value === "boolean") return !value;
  if (name === "autonomous") return 1 - value;
  return name === "state" && value === "running" ? "paused" : value;
};

const forms = new Set();
test.each(Object.keys(views))("%s changes nothing when a form is only opened and saved", async (file) => {
  const changed = new Set();
  // The second time each yes is a no, so that a form is not right by chance
  for (const isFlipped of [false, true]) {
    const saved = [];
    const answer = (path, data) => {
      const result = isFlipped ? JSON.parse(JSON.stringify(data), flip) : data;
      saved.push(...structuredClone([result].flat()));
      return result;
    };
    const findForms = () => [...document.body.querySelectorAll(".modal.is-active, form")].filter((form) => form.querySelector("input, select, textarea"));
    let open = [];
    const onAction = async () => {
      const opened = findForms().filter((form) => !open.includes(form));
      // "Save" is the last button. Another one can close the form.
      for (const button of opened.flatMap((form) => [...form.querySelectorAll("button")].reverse())) {
        if (!button.isConnected || button.disabled || (button.type !== "submit" && !button.closest(".modal-card-foot"))) continue;
        sent = [];
        await click(button);
        for (const { method, url, body } of sent.filter(({ method }) => ["PUT", "PATCH"].includes(method))) {
          const id = decodeURIComponent(url.split("/").at(-1));
          // A profile names its objective, too
          const before = saved.findLast((item) => isObject(item) && Object.entries(item).some(([name, value]) => value === id && name !== "objective"));
          forms.add(partOf(button, file));
          if (!before) changed.add(`${method} ${url}: not found`);
          for (const [name, [was, is]] of Object.entries(compare(before ?? {}, body))) {
            if (was !== undefined && is !== undefined) changed.add(`${partOf(button, file)}: ${name} from ${JSON.stringify(was)} to ${JSON.stringify(is)}`);
          }
        }
      }
      open = findForms();
    };
    await explore(views[file], () => {}, undefined, { refuse, onAction, answer });
  }
  expect([...changed]).toEqual([]);
}, 300000);

// Writes something else into a field, or chooses something else in a list, and sends the form again
const FIELDS = "input:not([type=radio], [type=checkbox], [type=file], [type=search], :disabled), textarea:not(:disabled), select:not([multiple], :disabled)";
const toObject = (body) => (body instanceof FormData ? Object.fromEntries(body) : body);
// A list can hold objects, which all have the same value as text, so its choice is a place in it
const readField = (field) => (field.matches("select") ? field.selectedIndex : field.value);
async function write(field, value) {
  vi.setSystemTime(Date.now() + 1);
  if (field.matches("select")) field.selectedIndex = value;
  else field.value = value;
  field.dispatchEvent(new Event(field.matches("select") ? "change" : "input", { bubbles: true }));
  await flushPromises();
}
function findOther(field) {
  if (field.matches("select")) return [...field.options].find(({ disabled, selected }) => !disabled && !selected)?.index;
  if (field.type === "number") return String(Number(field.value) + 1);
  return field.placeholder.startsWith("* * * * *") ? "0 0 2 2 *" : `${field.value}1`;
}
const describeField = (field) => field.id || field.getAttribute("aria-label") || field.closest(".field, tr, label")?.querySelector("label, th")?.textContent.trim() || field.placeholder || field.localName;
// Two of each, so that every list has something else to choose
const addSecond = (path, data) => {
  if (!Array.isArray(data) || data.length !== 1 || !isObject(data[0])) return data;
  const second = Object.entries(data[0]).map(([name, value]) => [name, ["id", "ability_id", "adversary_id", "paw", "name"].includes(name) ? `${value}-2` : value]);
  return [data[0], Object.fromEntries(second)];
};

const unsent = [
  // "Add 3 Potential Links" sends a request for each value and stops when the first one is refused, so this test never sees the last one
  "AddPotentialLinkModal: Enter a custom value",
  // "Discard" needs no command
  "CommandPopup: Command",
];
const seenUnsent = new Set();

const fields = new Set();
test.each(Object.keys(views))("%s sends what is written into its fields", async (file) => {
  const lost = new Set();
  const refuseForm = (method, url, body) => refuse(method, url, toObject(body));
  const onAction = async (repeat, element) => {
    const form = element.closest(".modal, form, tr");
    // Some buttons only name an object: Delete, Kill
    if (!form || !sent.length || !Object.keys(sent[0].body).length) return;
    for (const field of form.querySelectorAll(FIELDS)) {
      if (!field.isConnected || /search/i.test(field.placeholder)) continue;
      const before = readField(field);
      const other = findOther(field);
      if (other === undefined) continue;
      sent = [];
      await repeat();
      const first = sent.splice(0);
      await write(field, other);
      sent = [];
      await repeat();
      const name = `${partOf(field, file)}: ${describeField(field)}`;
      // Without a request, the form has refused the value itself
      if (sent.length && first.length) fields.add(name);
      if (sent.length && JSON.stringify(first) === JSON.stringify(sent)) lost.add(name);
      await write(field, before);
    }
  };
  for (const isFromTheEnd of [false, true]) {
    sent = [];
    await explore(views[file], () => { sent = []; }, undefined, { refuse: refuseForm, onAction, answer: addSecond, isFilledIn: true, isFromTheEnd });
  }
  unsent.filter((name) => lost.delete(name)).forEach((name) => seenUnsent.add(name));
  expect([...lost]).toEqual([]);
}, 300000);

test("the boxes and the forms are found", () => {
  // As many as today. Lower it only with a reason: 21 before the mark of a command was saved at once, without a form.
  expect(boxes.size).toBeGreaterThanOrEqual(20);
  // As many as today. Lower it only with a reason. A note to a command is saved by itself, without a form.
  expect(fields.size).toBeGreaterThanOrEqual(35);
  expect([...seenUnsent].sort()).toEqual(unsent);
  expect([...forms].sort()).toEqual(expect.arrayContaining(["CreateEditAbility", "CreateScheduleModal", "DetailsModal", "ObjectiveForm"]));
  expect(ofServer.filter((field) => !unsaid.has(field))).toEqual([]);
});
