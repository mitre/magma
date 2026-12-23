import { flushPromises, mount } from "@vue/test-utils";
import { h, ref } from "vue";
import { parse } from "vue/compiler-sfc";

// An editor is a part that a page gives a value to with v-model. What it shows and what the page holds are always the same:
// when the page changes the value, when somebody types, and when a key such as Tab or undo changes the text.
// The test finds the editors of magma, and those of the plugins next to it, itself.

const sources = import.meta.glob(["../**/*.vue", "!../plugins/**", "../../../*/gui/**/*.vue"], { query: "?raw", import: "default", eager: true });
const parts = import.meta.glob(["../**/*.vue", "!../plugins/**", "../../../*/gui/**/*.vue"], { import: "default" });
const scriptOf = (source) => {
  const { script, scriptSetup } = parse(source).descriptor;
  return `${script?.content ?? ""}${scriptSetup?.content ?? ""}`;
};
const editors = Object.keys(sources).filter((file) => /["'`]update:|\bdefineModel\b/.test(scriptOf(sources[file])));

// What else an editor needs, by its name. Without an entry it gets nothing.
const OPTIONS = { language: "bash", lineNumbers: true, items: [] };

const FIELD = "input, textarea";
// Opens an editor in a page that holds its value
async function open(file, start) {
  const editor = await parts[file]();
  const model = editor.emits.find((name) => name.startsWith("update:")).slice("update:".length);
  const held = ref(start);
  const options = Object.fromEntries(Object.entries(OPTIONS).filter(([name]) => name in editor.props));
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
