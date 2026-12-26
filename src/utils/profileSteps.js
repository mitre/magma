import { parseDocument, stringify } from "yaml";

/*
 * An adversary profile holds its steps in `atomic_ordering`. A step is a plain ability id, or
 * { ability_id, metadata: { step_id, group, executor_facts: { linux: [{ trait, value }] } } }.
 *
 * The screen works with rows, one for each step:
 *   row_id      id on the screen only
 *   ability_id  as in the profile
 *   ability     the ability on this server, undefined if there is none
 *   known       false if this server does not have the ability
 *   step_id     as in the profile, undefined for a new row
 *   group       the same for all rows that belong to one step on the screen, see toSteps()
 *   values      { linux: { "dir.path": "/etc" } }
 *   source      the step as it came, so that nothing gets lost on the way back, undefined for a new row
 *
 * The functions return new rows and never change the ones they are given.
 */

// Filled in by the server or the agent, see RESERVED in the server's agent, link and executor objects
const OWN_VARIABLES = [
  "server", "group", "paw", "location", "exe_name", "upstream_dest", "payload", "origin_link_id", "exfil",
];
const OWN_PREFIXES = ["payload:", "app."];

// The server refuses a step with values for any other system, and no agent runs on one
const SYSTEMS = ["linux", "darwin", "windows"];

const UNSAFE_NAMES = ["__proto__", "constructor", "prototype"];
// More than a thousand steps with values. Reading a broken file takes much longer the larger it is.
const MAX_FILE_LENGTH = 250000;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isBlank = (value) => String(value ?? "").trim() === "";
const isEmpty = (object) => Object.keys(object).length === 0;
// Also works for the reactive objects of a store, which structuredClone refuses
const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
// An object without a prototype, because its keys come from the profile
const newMap = (...sources) => Object.assign(Object.create(null), ...sources);

function newId() {
  // crypto.randomUUID is missing when the page is opened over plain http
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readValues(executorFacts) {
  const values = newMap();
  Object.entries(isObject(executorFacts) ? executorFacts : {}).forEach(([name, facts]) => {
    if (!Array.isArray(facts)) return;
    // The server does not tell Linux from linux
    const system = name.toLowerCase();
    values[system] ??= newMap();
    facts.forEach((fact) => {
      if (typeof fact?.trait !== "string" || fact.trait in values[system]) return;
      values[system][fact.trait] = String(fact.value ?? "");
    });
  });
  return values;
}

function givenValues(values = {}) {
  return Object.entries(values).filter(([, value]) => !isBlank(value));
}

function sameValues(values, others) {
  return JSON.stringify(givenValues(values)) === JSON.stringify(givenValues(others));
}

// Only the systems that changed are written anew
function writeValues(values, executorFacts) {
  const facts = newMap(isObject(executorFacts) ? executorFacts : {});
  const before = readValues(executorFacts);
  Object.keys(values).forEach((system) => {
    if (sameValues(values[system], before[system])) return;
    const names = Object.keys(facts).filter((name) => name.toLowerCase() === system);
    const old = names.flatMap((name) => facts[name] ?? []);
    names.forEach((name) => delete facts[name]);
    const given = givenValues(values[system]);
    if (!given.length) return;
    facts[system] = given.map(([trait, value]) => ({ ...old.find((fact) => fact?.trait === trait), trait, value }));
  });
  return facts;
}

// A step that is the same in `knownRows`, at the same place, stays the same row on the screen
export function readSteps(atomicOrdering, abilities, knownRows = []) {
  return (atomicOrdering ?? []).map((step, index) => {
    const known = knownRows[index];
    const isSame = known?.source !== undefined && JSON.stringify(known.source) === JSON.stringify(step);
    const ability_id = isObject(step) ? step.ability_id : step;
    const metadata = isObject(step?.metadata) ? step.metadata : {};
    const ability = abilities.find((known) => known.ability_id === ability_id);
    return {
      row_id: isSame ? known.row_id : newId(),
      ability_id,
      ability,
      known: Boolean(ability),
      step_id: metadata.step_id,
      group: metadata.group,
      values: readValues(metadata.executor_facts),
      source: clone(step),
    };
  });
}

// The same rows with the abilities that the server has now. A row stays when its ability is gone.
export function nameRows(rows, abilities) {
  return rows.map((row) => {
    const ability = abilities.find((known) => known.ability_id === row.ability_id);
    return { ...row, ability, known: Boolean(ability) };
  });
}

// A plain id stays plain, even if it is there twice: the server runs it once, as it always did.
// Any other row is an object with a step id, unless it holds nothing but the ability.
export function writeSteps(rows) {
  const stepIds = new Set();
  return rows.map((row) => {
    if (isPlain(row)) return row.source;
    const isRepeat = rows.some((other) => other !== row && other.ability_id === row.ability_id);
    const stepId = row.step_id && !stepIds.has(row.step_id) ? row.step_id : row.row_id;
    const step = writeStep(row, stepId, isRepeat);
    stepIds.add(step?.metadata?.step_id);
    return step;
  });
}

function isPlain(row) {
  const isPlainSource = row.source !== undefined && !isObject(row.source);
  return isPlainSource && !row.group && Object.values(row.values).every((values) => !givenValues(values).length);
}

function writeStep(row, stepId, isRepeat) {
  const source = isObject(row.source) ? clone(row.source) : { ability_id: row.ability_id };
  const { metadata = {}, ...fields } = source;
  // The server refuses a step in this form
  if (typeof row.ability_id !== "string" || !isObject(metadata)) return source;

  const { step_id, group, executor_facts, ...otherMetadata } = metadata;
  const before = readValues(executor_facts);
  const systems = Object.keys({ ...before, ...row.values });
  const isUnchanged =
    isObject(row.source) && row.group === group && systems.every((system) => sameValues(row.values[system], before[system]));
  if (isUnchanged) return { ...source, metadata: { ...metadata, step_id: stepId } };

  const facts = writeValues(row.values, executor_facts);
  const hasOtherFields = Object.keys(fields).length > 1 || !isEmpty(otherMetadata);
  if (!isRepeat && !row.group && isEmpty(facts) && !hasOtherFields) return row.ability_id;

  return {
    ...fields,
    metadata: {
      ...otherMetadata,
      step_id: stepId,
      ...(row.group && { group: row.group }),
      ...(!isEmpty(facts) && { executor_facts: facts }),
    },
  };
}

export function setValue(row, system, trait, value) {
  const values = newMap(row.values);
  values[system] = newMap(values[system]);
  values[system][trait] = value;
  return { ...row, values };
}

export function newRow(ability) {
  const { ability_id } = ability;
  return { row_id: newId(), ability_id, ability, known: true, step_id: undefined, group: undefined, values: newMap(), source: undefined };
}

function copyRow(row) {
  const values = newMap();
  Object.keys(row.values).forEach((system) => (values[system] = newMap(row.values[system])));
  const source = isObject(row.source) ? clone(row.source) : undefined;
  return { ...row, row_id: newId(), step_id: undefined, group: undefined, values, source };
}

// The steps on the screen: rows of one group that follow each other are one step with several uses
export function toSteps(rows) {
  const steps = [];
  rows.forEach((row) => {
    const { ability_id, ability, known, group } = row;
    const last = steps[steps.length - 1];
    if (group && last?.group === group && last.ability_id === ability_id) last.rows.push(row);
    else steps.push({ id: row.row_id, ability_id, ability, known, group, rows: [row] });
  });
  return steps;
}

export function moveStep(rows, from, to) {
  const steps = toSteps(rows);
  steps.splice(to, 0, ...steps.splice(from, 1));
  return steps.flatMap((step) => step.rows);
}

// Puts other rows in the place of a step, or removes it if there are none
export function replaceStep(rows, stepId, newRows) {
  return toSteps(rows).flatMap((step) => (step.id === stepId ? newRows : step.rows));
}

// Returns the rows of a new step
export function copyStep(step) {
  const group = step.rows.length > 1 ? newId() : undefined;
  return step.rows.map((row) => ({ ...copyRow(row), group }));
}

// Adds an empty use to the rows of one step
export function addUse(rows) {
  return joinUses([...rows, { ...copyRow(rows[0]), values: newMap(), source: undefined }]);
}

// One use alone is not a group
function joinUses(rows) {
  const group = rows.length > 1 ? rows[0].group ?? newId() : undefined;
  return rows.map((row) => ({ ...row, group }));
}

// Puts ticked values, such as { "dir.path": ["/etc", "/opt"] }, into the rows of one step, in every combination.
// A variable without a value runs every known one, so the values first fill each use that has none for them.
// The combinations that are still missing become new uses, with the other values of the last use.
// Returns the rows and, as `added`, the ids of those that were filled or are new.
export function addValues(rows, choices) {
  const newUse = (row, set) => ({ ...copyRow(fillRow(row, set)), source: undefined });
  const uses = rows.flatMap((row) => {
    const open = Object.entries(choices).filter(([trait]) => Object.values(row.values).every((values) => isBlank(values[trait])));
    if (!open.length) return [{ row, isAdded: false }];
    return combineValues(open).map((set, index) => ({ row: index ? newUse(row, set) : fillRow(row, set), isAdded: true }));
  });

  const hasSet = (row, set) => describeValues(fillRow(row, set)) === describeValues(row);
  const missing = combineValues(Object.entries(choices)).filter((set) => !uses.some(({ row, isAdded }) => isAdded && hasSet(row, set)));
  uses.push(...missing.map((set) => ({ row: newUse(rows[rows.length - 1], set), isAdded: true })));

  const present = new Set(uses.filter(({ isAdded }) => !isAdded).map(({ row }) => describeValues(row)));
  const eachOnce = uses.filter(({ row, isAdded }) => {
    if (!isAdded) return true;
    const text = describeValues(row);
    const isNew = !present.has(text);
    present.add(text);
    return isNew;
  });
  return {
    rows: joinUses(eachOnce.map(({ row }) => row)),
    added: eachOnce.filter(({ isAdded }) => isAdded).map(({ row }) => row.row_id),
  };
}

// Every value of one variable with every value of the others, as operations combine them:
// [["a", ["1", "2"]], ["b", ["3"]]] gives [{ a: "1", b: "3" }, { a: "2", b: "3" }]
function combineValues(choices) {
  return choices.reduce(
    (sets, [trait, values]) => sets.flatMap((set) => values.map((value) => ({ ...set, [trait]: value }))),
    [{}]
  );
}

// The values go to every system whose command has the variable
function fillRow(row, set) {
  return Object.entries(findVariables(row.ability)).reduce(
    (filled, [system, variables]) => variables
      .filter((trait) => Object.hasOwn(set, trait))
      .reduce((changed, trait) => setValue(changed, system, trait, set[trait]), filled),
    row
  );
}

// The same text for rows with the same values, whatever their order
function describeValues(row) {
  return JSON.stringify(Object.entries(row.values).flatMap(([system, values]) => (
    givenValues(values).map(([trait, value]) => JSON.stringify([system, trait, value.trim()]))
  )).sort());
}

export function removeUse(rows, rowId) {
  return joinUses(rows.filter((row) => row.row_id !== rowId));
}

// The server runs a plain id only once, however often the profile lists it
export function isListedBefore(rows, row) {
  if (!isPlain(row)) return false;
  const first = rows.find((other) => other.ability_id === row.ability_id && isPlain(other));
  return first.row_id !== row.row_id;
}

// The server keeps fields it does not know, but does not start a profile that has them
export function unknownFields(row) {
  if (!isObject(row.source)) return [];
  const { ability_id, metadata, ...fields } = row.source;
  const { step_id, group, executor_facts, ...otherMetadata } = isObject(metadata) ? metadata : {};
  return Object.keys({ ...fields, ...otherMetadata });
}

// The variables that need a value, for each system: { linux: ["dir.path"] }
export function findVariables(ability) {
  const variables = newMap();
  (ability?.executors ?? []).forEach(({ platform, command }) => {
    if (!SYSTEMS.includes(platform)) return;
    const found = [...(command ?? "").matchAll(/#{(.*?)}/gs)]
      // Without filters: host.file.path[filters(max=3)]
      .map((match) => match[1].split("[")[0])
      .filter((name) => !OWN_VARIABLES.includes(name) && !OWN_PREFIXES.some((prefix) => name.startsWith(prefix)));
    variables[platform] = [...new Set([...(variables[platform] ?? []), ...found])];
  });
  return variables;
}

// The variables without a value in this row, only for systems where one is missing.
// The facts of the operation can still provide them.
export function missingValues(row) {
  const missing = newMap();
  Object.entries(findVariables(row.ability)).forEach(([system, variables]) => {
    const names = variables.filter((name) => isBlank(row.values[system]?.[name]));
    if (names.length) missing[system] = names;
  });
  return missing;
}

// The missing values that make the server leave out this row: a variable with a value for one system
// does not come from the facts of the operation on another one.
export function skippedSystems(row) {
  const skipped = newMap();
  Object.entries(missingValues(row)).forEach(([system, variables]) => {
    const names = variables.filter((name) => Object.values(row.values).some((values) => !isBlank(values[name])));
    if (names.length) skipped[system] = names;
  });
  return skipped;
}

// For each step: the facts it collects and requires, the required ones that no step up to this one
// collects, and the ids of the steps it depends on or that depend on it
export function findDependencies(steps) {
  const facts = steps.map(({ ability }) => ({
    collects: new Set((ability?.executors ?? []).flatMap((executor) =>
      executor.parsers.flatMap((parser) => parser.parserconfigs.map((config) => config.source)))),
    requires: new Set((ability?.requirements ?? []).flatMap((requirement) =>
      requirement.relationship_match.map((match) => match.source))),
  }));
  const share = (some, others) => [...some].some((name) => others.has(name));
  return facts.map(({ collects, requires }, index) => ({
    collects: [...collects],
    requires: [...requires],
    unmet: [...requires].filter((name) => !facts.slice(0, index + 1).some((other) => other.collects.has(name))),
    needs: steps.filter((_, i) => i <= index && share(requires, facts[i].collects)).map((step) => step.id),
    unlocks: steps.filter((_, i) => i >= index && share(collects, facts[i].requires)).map((step) => step.id),
  }));
}

// `profile` in the form of the server, returns the text of a YAML file
export function exportProfile(profile, abilities) {
  const usedIds = new Set(profile.atomic_ordering.map((step) => step?.ability_id ?? step));
  const file = {
    id: profile.adversary_id,
    name: profile.name,
    description: profile.description,
    objective: profile.objective || undefined,
    tags: profile.tags?.length ? profile.tags : undefined,
    atomic_ordering: profile.atomic_ordering,
    // For the reader of the file only, the import skips it
    abilities: newMap(),
  };
  abilities
    .filter((ability) => usedIds.has(ability.ability_id))
    .forEach(({ ability_id, name, tactic, technique_name, technique_id, executors }) => {
      file.abilities[ability_id] = {
        name,
        tactic,
        technique_name,
        technique_id,
        executors: executors.map(({ name, platform, command }) => ({ name, platform, command })),
      };
    });
  // The server reads YAML 1.1, where more words need quotes, such as yes and 12:30
  return stringify(file, { compat: "yaml-1.1", lineWidth: 0, aliasDuplicateObjects: false });
}

// Returns a profile in the form of the server, or throws an Error with a message for the user
export function importProfile(file) {
  const text = withoutAbilities(String(file ?? ""));
  if (isBlank(text)) throw new Error("The file holds no profile.");
  if (text.length > MAX_FILE_LENGTH) throw new Error("The file is too large for a profile.");

  const profile = readYaml(text, "core");
  if (!isObject(profile)) throw new Error("The file holds no profile.");
  // The same file with every value as text, so that 010 or 1.10 stay as written
  const asText = readYaml(text, "failsafe");

  const imported = { atomic_ordering: importSteps(profile.atomic_ordering, asText.atomic_ordering, profile) };
  const adversaryId = readText(profile.id ?? profile.adversary_id, asText.id ?? asText.adversary_id, '"id"');
  if (adversaryId) imported.adversary_id = adversaryId;
  ["name", "description", "objective"].forEach((field) => {
    const value = readText(profile[field], asText[field], `"${field}"`);
    if (value) imported[field] = value;
  });
  if (isBlank(imported.name)) throw new Error('The profile has no "name".');
  if (profile.tags !== undefined && profile.tags !== null) {
    if (!Array.isArray(profile.tags)) throw new Error('"tags" must be a list.');
    imported.tags = profile.tags.map((tag, index) => readText(tag, asText.tags[index], 'Each of the "tags"'));
  }
  return imported;
}

// The descriptions at the end of an exported file are not needed. Older versions wrote them without
// quotes and once for each use, which is not valid YAML.
function withoutAbilities(text) {
  const lines = text.split("\n");
  const start = lines.findLastIndex((line) => line.startsWith("abilities:"));
  const isLast = start >= 0 && lines.slice(start + 1).every((line) => /^(\s|#|$)/.test(line));
  return isLast ? lines.slice(0, start).join("\n") : text;
}

function readYaml(text, schema) {
  try {
    const document = parseDocument(text, { schema, logLevel: "error" });
    const [problem] = [...document.errors, ...document.warnings];
    if (problem) throw problem;
    const content = document.toJS();
    checkNames(content);
    return content;
  } catch (error) {
    throw new Error(`Cannot read the file: ${describeProblem(error)}`);
  }
}

function describeProblem(error) {
  if (error instanceof RangeError || error.code === "RESOURCE_EXHAUSTION") return "it is nested too deeply.";
  return error.message.split("\n")[0].slice(0, 200);
}

function checkNames(value) {
  if (value === null || typeof value !== "object") return;
  Object.entries(value).forEach(([name, child]) => {
    if (UNSAFE_NAMES.includes(name)) throw new Error(`the name "${name}" is not allowed.`);
    checkNames(child);
  });
}

function readText(value, asText, label) {
  if (value === undefined || value === null) return "";
  if (typeof value === "object") throw new Error(`${label} must be text.`);
  return asText;
}

function importSteps(steps, asText, profile) {
  if (steps === null && "atomic_ordering" in profile) return [];
  if (!Array.isArray(steps)) throw new Error('The profile has no list of steps ("atomic_ordering").');
  const stepIds = new Set();
  return steps.map((step, index) => {
    const label = `Step ${index + 1}`;
    const imported = importStep(step, asText[index], label);
    const stepId = imported.metadata?.step_id;
    if (stepId && stepIds.has(stepId)) throw new Error(`${label} uses the "step_id" "${stepId}" of another step.`);
    stepIds.add(stepId);
    return imported;
  });
}

function importStep(step, asText, label) {
  if (!isObject(step)) {
    const abilityId = readText(step, asText, label);
    if (isBlank(abilityId)) throw new Error(`${label} is empty.`);
    return abilityId;
  }
  const abilityId = readText(step.ability_id, asText.ability_id, `${label}: "ability_id"`);
  if (isBlank(abilityId)) throw new Error(`${label} has no "ability_id".`);
  const { metadata, ...fields } = step;
  if (metadata === undefined || metadata === null) return { ...fields, ability_id: abilityId };

  if (!isObject(metadata)) throw new Error(`${label}: "metadata" must hold named fields.`);
  const { step_id, group, executor_facts, ...imported } = metadata;
  const stepId = readText(step_id, asText.metadata.step_id, `${label}: "step_id"`);
  const groupName = readText(group, asText.metadata.group, `${label}: "group"`);
  if (stepId) imported.step_id = stepId;
  if (groupName) imported.group = groupName;
  if (executor_facts !== undefined && executor_facts !== null) {
    imported.executor_facts = importFacts(executor_facts, asText.metadata.executor_facts, label);
  }
  return { ...fields, ability_id: abilityId, metadata: imported };
}

function importFacts(executorFacts, asText, label) {
  if (!isObject(executorFacts)) throw new Error(`${label}: "executor_facts" must hold a list for each system.`);
  const imported = {};
  Object.entries(executorFacts).forEach(([system, facts]) => {
    if (!Array.isArray(facts)) throw new Error(`${label}: the values for ${system} must be a list.`);
    const traits = new Set();
    imported[system] = facts.map((fact, index) => {
      const factAsText = asText[system][index];
      const trait = isObject(fact) ? readText(fact.trait, factAsText.trait, `${label}: "trait"`) : "";
      if (isBlank(trait)) throw new Error(`${label}: a value for ${system} has no "trait".`);
      if (traits.has(trait)) throw new Error(`${label} sets "${trait}" twice for ${system}.`);
      traits.add(trait);
      return { ...fact, trait, value: readText(fact.value, factAsText.value, `${label}: the "value" of "${trait}"`) };
    });
  });
  return imported;
}
