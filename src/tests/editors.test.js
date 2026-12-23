import { flushPromises, mount } from "@vue/test-utils";
import pug from "pug";
import { h, ref } from "vue";
import { parse } from "vue/compiler-sfc";

// An editor is a part that a page gives a text to with v-model, and that has a field to type in. What it shows and what the page holds are always the same:
// when the page changes the value, when somebody types, and when a key such as Tab or undo changes the text.
// The test finds the editors of magma, and those of the plugins next to it, itself.

const sources = import.meta.glob(["../**/*.vue", "!../plugins/**", "../../../*/gui/**/*.vue"], { query: "?raw", import: "default", eager: true });
const parts = import.meta.glob(["../**/*.vue", "!../plugins/**", "../../../*/gui/**/*.vue"], { import: "default" });

// The script or the template can send the value
const sendsValue = (source) => /["'`]update:|\bdefineModel\b/.test(source);
const nodesOf = (node) => [node, ...(node.children ?? []).flatMap(nodesOf)];
function readTemplate(source) {
  const { template } = parse(source).descriptor;
  if (!template) return [];
  const html = template.lang === "pug" ? pug.render(template.content, { doctype: "html" }) : template.content;
  return nodesOf(parse(`<template>${html}</template>`).descriptor.template.ast).filter(({ tag }) => tag);
}
const withoutText = ["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"];
// A page can write <CodeEditor> or <code-editor>
const plainName = (name) => name.replaceAll("-", "").toLowerCase();
const isField = ({ tag, props }) => (
  ["textarea", "prismeditor"].includes(plainName(tag))
  || (tag === "input" && !withoutText.includes(props.find(({ name }) => name === "type")?.value?.content))
);
// { file: source } of the parts that send a value and have a field, also one that lies in another editor
function findEditors(files) {
  const templates = Object.entries(files).filter(([, source]) => sendsValue(source)).map(([file, source]) => [file, readTemplate(source)]);
  const nameOf = (file) => plainName(file.match(/([\w-]+)\.vue$/)[1]);
  let found = [];
  let count;
  do {
    count = found.length;
    const names = found.map(nameOf);
    found = templates.filter(([, nodes]) => nodes.some((node) => isField(node) || names.includes(plainName(node.tag)))).map(([file]) => file);
  } while (found.length > count);
  return found;
}

// The name of the value. A part that only its template sends from does not have to declare it.
function modelOf(file, { emits }) {
  const declared = (Array.isArray(emits) ? emits : Object.keys(emits ?? {})).find((name) => name.startsWith("update:"));
  return (declared ?? sources[file].match(/["'`](update:\w+)/)?.[1] ?? "update:modelValue").slice("update:".length);
}
// False for a yes or no, a number or a list
function takesText(file, editor) {
  const prop = editor.props?.[modelOf(file, editor)];
  const types = [prop?.type ?? prop].flat().filter((type) => typeof type === "function");
  return !types.length || types.includes(String);
}
const editors = [];
for (const file of findEditors(sources)) if (takesText(file, await parts[file]())) editors.push(file);

// What else an editor needs, by its name. Without an entry it gets nothing.
const OPTIONS = { language: "bash", lineNumbers: true, items: [] };

const FIELD = ["textarea", `input${withoutText.map((type) => `:not([type=${type}])`).join("")}`].join(", ");
// Opens an editor in a page that holds its value
async function open(file, start) {
  const editor = await parts[file]();
  const model = modelOf(file, editor);
  const held = ref(start);
  const options = Object.fromEntries(Object.entries(OPTIONS).filter(([name]) => name in (editor.props ?? {})));
  const page = () => h("div", h(editor, { ...options, [model]: held.value, [`onUpdate:${model}`]: (value) => { held.value = value; } }));
  const wrapper = mount({ render: page }, { attachTo: document.body });
  await flushPromises();
  const field = wrapper.find(FIELD);
  // The coloured text lies over the field. It is what a person reads. The field can be another one by now.
  const show = () => [...new Set([wrapper.find(FIELD).element.value, ...wrapper.findAll("pre").map(({ element }) => element.textContent)])].join(" and ");
  return { wrapper, held, field, show };
}

let keysThatChange = 0;
afterEach(() => { document.body.innerHTML = ""; });

test("every editor is found", () => {
  // As many as today. Lower it only with a reason.
  expect(editors.filter((file) => !file.startsWith("../../../")).length).toBeGreaterThanOrEqual(2);
});

// Each way to write an editor, and parts that take a value but no text
test.each([
  [true, "defineModel", `<script setup>const text = defineModel();</script><template><input v-model="text"></template>`],
  [true, "an event of the script", `<script setup>defineEmits(["update:modelValue"]);</script><template><textarea /></template>`],
  [true, "an event of the template only", `<template><input type="text" @input="$emit('update:modelValue', $event.target.value)"></template>`],
  [true, "pug", `<template lang="pug">\ndiv\n  template(v-if="isOpen")\n    prism-editor(@input="$emit('update:modelValue', '')")\n</template>`],
  [true, "another editor inside", `<template><InNer @update:model-value="$emit('update:modelValue', $event)" /></template>`],
  [true, "another editor inside, with a hyphen", `<template><in-ner @update:model-value="$emit('update:modelValue', $event)" /></template>`],
  [false, "a button", `<script setup>const isOpen = defineModel({ type: Boolean });</script><template><button @click="isOpen = !isOpen">input</button></template>`],
  [false, "a tick", `<script setup>const isOn = defineModel();</script><template><input type="checkbox" v-model="isOn"></template>`],
  [false, "a field that keeps its text", `<template><input v-model="text"></template>`],
])("%s: %s makes an editor", (expected, _, source) => {
  const inner = `<script setup>defineModel();</script><template><textarea /></template>`;
  expect(findEditors({ "Outer.vue": source, "InNer.vue": inner }).includes("Outer.vue")).toBe(expected);
});

describe.each(editors)("%s", (file) => {
  test("shows a value that the page changes", async () => {
    const { held, show } = await open(file, "first");
    const shown = [show()];
    for (const value of ["second", "", "third"]) {
      held.value = value;
      await flushPromises();
      shown.push(show());
    }
    expect(shown).toEqual(["first", "second", "", "third"]);
  });

  test("shows the value of the page again after somebody has typed", async () => {
    const { held, field, show } = await open(file, "saved");
    await field.setValue("typed");
    expect([held.value, show()]).toEqual(["typed", "typed"]);
    held.value = "saved";
    await flushPromises();
    expect(show()).toBe("saved");
  });

  // Else "undo" puts the command of a removed row, or changes that were thrown away, into what is saved
  test("brings back with undo only what was typed after the page changed the value", async () => {
    const { wrapper, held, field, show } = await open(file, "first");
    await field.setValue("typed before");
    held.value = "second";
    await flushPromises();
    const next = wrapper.find(FIELD);
    await next.setValue("typed after");
    const seen = new Set();
    for (let count = 0; count < 5; count += 1) {
      await next.trigger("keydown", { keyCode: 90, ctrlKey: true, metaKey: true });
      expect(held.value).toBe(show());
      seen.add(show());
    }
    expect(["second", "typed after"]).toEqual(expect.arrayContaining([...seen]));
  });

  test("keeps every character and the place of the cursor while somebody types", async () => {
    const { held, field, show } = await open(file, "echo end");
    const { element } = field;
    element.focus();
    element.setSelectionRange(5, 5);
    const type = (character) => {
      element.setRangeText(character, element.selectionStart, element.selectionEnd, "end");
      element.dispatchEvent(new InputEvent("input", { bubbles: true, data: character }));
    };
    for (const character of "one ") {
      type(character);
      await flushPromises();
    }
    expect([held.value, show(), element.selectionStart]).toEqual(["echo one end", "echo one end", 9]);
    // Faster than the page draws
    [..."two "].forEach(type);
    await flushPromises();
    expect([held.value, show(), element.selectionStart]).toEqual(["echo one two end", "echo one two end", 13]);
    expect(document.activeElement).toBe(element);
  });

  test("gives the page what a key has changed", async () => {
    const different = [];
    const modifiers = [{}, { shiftKey: true }, { ctrlKey: true, metaKey: true }, { ctrlKey: true, metaKey: true, shiftKey: true }];
    // The cursor at the end of the text, and a chosen text
    for (const [start, end] of [[6, 6], [2, 4]]) {
      const { wrapper, held, field, show } = await open(file, "  ab  ");
      let isChanged = true;
      for (let keyCode = 0; keyCode < 256; keyCode += 1) {
        for (const modifier of modifiers) {
          // Two texts, so that there is something to undo
          if (isChanged) for (const text of ["  abc ", "  ab  "]) await field.setValue(text);
          field.element.setSelectionRange(start, end);
          await field.trigger("keydown", { keyCode, ...modifier });
          isChanged = show() !== "  ab  ";
          keysThatChange += Number(isChanged);
          if (show() !== held.value) different.push(`key ${[...Object.keys(modifier), keyCode].join(" ")}: shows "${show()}", the page has "${held.value}"`);
        }
      }
      wrapper.unmount();
    }
    expect(different).toEqual([]);
  }, 60000);
});

// Else the test above has pressed keys that no editor knows
test("some keys change the text by themselves", () => {
  expect(keysThatChange).toBeGreaterThanOrEqual(20);
});
