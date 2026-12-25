import { babelParse, compileTemplate, parse, walk } from "vue/compiler-sfc";

// What takes page markup: a property, an option, or a function. The number is the position of the markup in the call.
const properties = ["innerHTML", "outerHTML", "srcdoc"];
const options = [...properties, "html", "allowHTML", "template", "formatter", "highlight"];
const functions = {
  insertAdjacentHTML: 1, createContextualFragment: 0, parseFromString: 0, parseHTMLUnsafe: 0, setHTMLUnsafe: 0, html: 0,
};
// The libraries for pop-ups, and the option that holds the words
const popups = new Map([["bulma-toast", "message"]]);

// A template writes .innerHTML for a property and ^srcdoc for an attribute
export const nameOf = (node) => (typeof node?.value === "string" ? node.value.replace(/^[.^]/, "") : node?.name);
export const isCall = ({ type }) => ["CallExpression", "OptionalCallExpression"].includes(type);
const isDocument = (node) => node.type === "Identifier" && node.name === "document";

// True for a text that never changes and for a text node
export function isPlain(node) {
  switch (node?.type) {
    case "StringLiteral":
    case "NullLiteral":
      return true;
    case "BooleanLiteral":
      return !node.value;
    case "TemplateLiteral":
      return !node.expressions.length;
    case "BinaryExpression":
      return isPlain(node.left) && isPlain(node.right);
    case "ConditionalExpression":
      return isPlain(node.consequent) && isPlain(node.alternate);
    case "CallExpression":
      return node.callee.type === "MemberExpression" && isDocument(node.callee.object) && node.callee.property.name === "createTextNode";
    default:
      return false;
  }
}

function findInCall({ callee, arguments: given }) {
  if (!["MemberExpression", "OptionalMemberExpression"].includes(callee.type)) return undefined;
  const name = nameOf(callee.property);
  if (["setAttribute", "setAttributeNS"].includes(name)) return properties.includes(given.at(-2)?.value) ? given.at(-1) : undefined;
  if (isDocument(callee.object) && ["write", "writeln"].includes(name)) return given[0];
  return Object.hasOwn(functions, name) ? given[functions[name]] : undefined;
}

export const readScript = (code) => babelParse(code, { sourceType: "module", plugins: ["typescript"] }).program;

// The names a script gives to a library for pop-ups, each with the option that holds the words
function findPopups(code) {
  const imports = readScript(code).body.filter(({ type, source }) => type === "ImportDeclaration" && popups.has(source.value));
  return imports.flatMap(({ source, specifiers }) => specifiers.map(({ local }) => [local.name, popups.get(source.value)]));
}

// The option of the words, if this is a name of a library for pop-ups. A template reads the names of its script from _ctx.
function findPopup(node, parent, names) {
  if (node.type === "Identifier") return [parent.property, parent.key].includes(node) ? undefined : names.get(node.name);
  return node.type === "MemberExpression" && node.object.name === "_ctx" ? names.get(nameOf(node.property)) : undefined;
}

// The words of a pop-up, if they can be read right where it is opened
function findWords(call, popup, option) {
  const [settings] = isCall(call) && call.callee === popup ? call.arguments : [];
  const given = settings?.type === "ObjectExpression" ? settings.properties : [];
  const isReadable = given.every(({ type, computed }) => type === "ObjectProperty" && !computed);
  return isReadable ? given.findLast(({ key }) => nameOf(key) === option)?.value : undefined;
}

function findInScript(code, names) {
  const places = [];
  const add = (node, value) => places.push({ code: code.slice(node.start, node.end).replace(/\s+/g, " "), isPlain: isPlain(value) });

  walk(readScript(code), {
    enter(node, parent) {
      if (node.type === "ImportDeclaration" || node.type === "ObjectPattern") {
        this.skip();
      } else if (node.type === "StringLiteral" && popups.has(node.value)) {
        // Loaded or handed on in another way than with import: nobody can tell here what it is used for
        add(parent);
      } else if (node.type === "AssignmentExpression" && options.includes(nameOf(node.left.property))) {
        add(node, node.right);
      } else if (["ObjectProperty", "ObjectMethod"].includes(node.type) && options.includes(nameOf(node.key))) {
        add(node, node.value);
      } else if (isCall(node) && findInCall(node)) {
        add(node, findInCall(node));
      } else if (findPopup(node, parent, names)) {
        add(parent, findWords(parent, node, findPopup(node, parent, names)));
      }
    },
  });
  return places;
}

// The scripts of a source file, and its template in the compiled form
export function readCodes(file, source) {
  const { template, script, scriptSetup } = file.endsWith(".vue") ? parse(source).descriptor : { script: { content: source } };
  const codes = [script, scriptSetup].filter(Boolean).map(({ content }) => content);
  if (template) {
    // The same settings as in the build
    const preprocess = { preprocessLang: template.lang, preprocessOptions: { doctype: "html" } };
    codes.push(compileTemplate({ source: template.content, filename: file, id: file, ...preprocess }).code);
  }
  return codes;
}

// Finds the places of a source file that take page markup. In the compiled form of a template v-html and a bound property are
// both an option called innerHTML.
export function findMarkup(file, source) {
  const codes = readCodes(file, source);
  // The scripts and the template of a component share the imported names
  const names = new Map(codes.flatMap(findPopups));
  return codes.flatMap((code) => findInScript(code, names));
}
