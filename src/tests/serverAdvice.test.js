import { babelParse, compileTemplate, parse, walk } from "vue/compiler-sfc";

const files = import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**"], { query: "?raw", import: "default", eager: true });

// Every text of a source file. A template is read in its compiled form, where a paragraph is one text again.
function findTexts([file, source]) {
  const { template, script, scriptSetup } = file.endsWith(".vue") ? parse(source).descriptor : { script: { content: source } };
  const codes = [script, scriptSetup].filter(Boolean).map(({ content }) => content);
  if (template) {
    const preprocess = { preprocessLang: template.lang, preprocessOptions: { doctype: "html" } };
    codes.push(compileTemplate({ source: template.content, filename: file, id: file, ...preprocess }).code);
  }
  const texts = [];
  for (const code of codes) {
    walk(babelParse(code, { sourceType: "module" }).program, {
      enter(node) {
        if (node.type === "StringLiteral") texts.push(node.value);
        if (node.type === "TemplateLiteral") texts.push(node.quasis.map(({ value }) => value.cooked).join("..."));
      },
    });
  }
  return texts.map((text) => ({ file, text: text.replace(/\s+/g, " ").trim() }));
}

// Tells the reader to change a file with the settings of Caldera. "The change" is not a request.
const changes = /(?<!\b(?:the|a|this|your|every) )\b(add|change|delete|edit|enter|put|remove|replace|set|write)\b/i;
const settings = /\b(settings?|config(uration)?) files?\b|\bconf\/|\b\w+\.ya?ml\b/i;
const stopsFirst = /\bstop (Caldera|the server)\b.*\bthen start\b|\bwhile (Caldera|the server) is stopped\b/i;
const isAdvice = ({ text }) => changes.test(text) && settings.test(text);

// Compiles every page, so it may take longer than other tests.
// When Caldera stops, it writes its own settings over the file. What was changed in the file while it ran is lost.
test("a page that sends the reader to a settings file says to stop Caldera first", () => {
  expect(Object.keys(files).length).toBeGreaterThanOrEqual(78);
  const texts = Object.entries(files).flatMap(findTexts);
  expect(texts.length).toBeGreaterThan(5000);
  const advice = texts.filter(isAdvice);
  expect(advice.length).toBeGreaterThanOrEqual(1);
  const wrong = advice.filter(({ text }) => !stopsFirst.test(text) || /\brestart/i.test(text));
  expect(wrong).toEqual([]);
}, 60000);
