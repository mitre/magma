import { babelParse, extractIdentifiers, parse, walk, walkIdentifiers } from "vue/compiler-sfc";

const isPluginPage = ([file]) => file.startsWith("../../../");
const folderOf = (file) => file.split("/")[3];
// Like Caldera, takes a folder next to magma for a plugin only when it holds hook.py
const hooks = Object.keys(import.meta.glob("../../../*/hook.py")).map(folderOf);
const pluginFiles = Object.keys(import.meta.glob("../../../*/gui/**"));
const plugins = [...new Set(pluginFiles.map(folderOf))].filter((folder) => hooks.includes(folder));

// The pages of magma, and those of the plugins next to it. The build copies the latter to src/plugins.
const pages = Object.entries(
  import.meta.glob(["../**/*.vue", "!../plugins/**", "../../../*/gui/**/*.vue"], {
    query: "?raw",
    import: "default",
    eager: true,
  })
).filter((page) => !isPluginPage(page) || plugins.includes(folderOf(page[0])));
const components = pages.filter(([, source]) => parse(source).descriptor.scriptSetup);

// What makes a ref, and the functions of Vue that take the ref itself
const makesRef = ["ref", "shallowRef", "customRef", "toRef", "computed", "defineModel", "useTemplateRef"];
const makesRefs = ["toRefs", "storeToRefs"];
const takesRef = ["watch", "provide", "unref", "toValue", "isRef", "triggerRef"];
// Our own functions that take the ref itself. The test fails when an entry is no longer needed.
const exceptions = {
  login: "authStore.js reads the value",
  useDialog: "dialog.js reads the value when the window opens",
  useCloseQuestion: "question.js reads the value when somebody writes in the window",
  useBoxSize: "boxSize.js reads the value when the page is there",
  useChartSize: "boxSize.js reads the values when the box gets another size",
};

function namesOfRefs({ id, init }) {
  const maker = init?.type === "CallExpression" && init.callee.name;
  const hasRefs = id.type === "ObjectPattern" ? makesRefs.includes(maker) : makesRef.includes(maker);
  return hasRefs ? extractIdentifiers(id).map(({ name }) => name) : [];
}

// All uses of the refs of a component in its script, with the function that gets the ref, if any
function findRefUses(source) {
  const { script, scriptSetup } = parse(source).descriptor;
  const uses = [];
  for (const { content, lang, loc } of [script, scriptSetup].filter(Boolean)) {
    const { program } = babelParse(content, { sourceType: "module", plugins: lang === "ts" ? ["typescript"] : [] });
    walk(program, {
      enter({ type, body }) {
        if (type !== "Program" && type !== "BlockStatement") return;
        const refs = body.flatMap((line) => (line.declaration ?? line).declarations ?? []).flatMap(namesOfRefs);
        if (!refs.length) return;
        // Leaves out other variables with the same name
        walkIdentifiers({ type: "Program", body }, (id, parent, parents) => {
          if (!refs.includes(id.name)) return;
          const readsValue = parent.object === id && !parent.computed && parent.property.name === "value";
          const call = parent.type === "ArrayExpression" ? parents.at(-2) : parent;
          const takenBy = call.type === "CallExpression" && call.callee !== id && (call.callee.name ?? call.callee.property?.name);
          uses.push({ place: `line ${loc.start.line + id.loc.start.line - 1}: ${id.name}`, readsValue, takenBy });
        });
      },
    });
  }
  return uses;
}

test("the components with <script setup> are found", () => {
  const own = components.filter((component) => !isPluginPage(component));
  expect(own.length).toBeGreaterThan(55);
  expect(own.flatMap(([, source]) => findRefUses(source)).length).toBeGreaterThan(400);
});

// Skipped when magma is not in the plugins folder of Caldera
test.skipIf(!plugins.length)("the pages of every plugin with a gui folder are found", () => {
  const found = pages.filter(isPluginPage).map(([file]) => folderOf(file));
  expect(plugins.filter((plugin) => !found.includes(plugin))).toEqual([]);
});

// In the build, "this" is undefined in <script setup>. The dev server and the
// tests give it a value, so the fault shows only in the built pages.
test.each(components)("%s does not use this in <script setup>", (_, source) => {
  const { content } = parse(source).descriptor.scriptSetup;
  expect(content.match(/\bthis\.\w+/g)).toBeNull();
});

// A ref is an object, so without .value a condition is always true, and an assignment replaces the ref.
test.each(pages)("%s reads and changes its refs with .value", (_, source) => {
  const wrong = findRefUses(source).filter(({ readsValue, takenBy }) => !readsValue && !takesRef.includes(takenBy) && !exceptions[takenBy]);
  expect(wrong.map(({ place }) => place)).toEqual([]);
});

test("the exceptions are still needed", () => {
  const takers = pages.flatMap(([, source]) => findRefUses(source)).filter(({ readsValue }) => !readsValue).map(({ takenBy }) => takenBy);
  expect(Object.keys(exceptions).filter((name) => !takers.includes(name))).toEqual([]);
});
