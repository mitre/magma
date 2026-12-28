/*
 * An objective in everyday words, and how far an operation is towards it.
 *
 * Core keeps objectives in app/objects/c_objective.py and their goals in app/objects/secondclass/c_goal.py.
 * A server that knows limits sends `limits` and `run_every_step` with every objective, and `progress` and
 * `stopped_because` with every operation. For other servers the pages show what is there.
 */
import { countFacts } from "./factNames";
import { isOver } from "./operationResults";

// The objective of a profile without its own one. A user can give it another name, its id stays (DEFAULT_OBJECTIVE_ID of
// core, app/objects/c_adversary.py). Older servers find it by its name.
export const DEFAULT_ID = "495a9828-cab1-44dd-a0ca-66e58177d8cc";
export const DEFAULT_NAME = "default";
export const findDefault = (objectives) =>
  objectives.find(({ id }) => id === DEFAULT_ID) ?? objectives.find(({ name }) => name === DEFAULT_NAME);

// The server stores any text as the name of a fact, and an older file can hold anything
const isText = (value) => typeof value === "string";
export const isReadable = (goal) =>
  isText(goal?.target) && !/[\r\n\u2028\u2029]/.test(goal.target) && Number.isInteger(goal.count)
    && isText(goal.operator ?? "") && (isText(goal.value ?? "") || Number.isFinite(goal.value));

export const countUnreadable = (count) => (count === 1 ? "1 goal cannot be read." : `${count} goals cannot be read.`);

// The default objective holds one goal that is never reached, so that every step runs
const ENDLESS_COUNT = 2 ** 20;
export const isEndless = (goal) => goal?.target === "exhaustion" && goal.count >= ENDLESS_COUNT;

// How the server compares a found value. `many` is the form after a plural.
export const CONDITIONS = [
  { operator: "*", words: "any value" },
  { operator: "==", words: "is", many: "are" },
  { operator: "in", words: "contains", many: "contain" },
  { operator: ">", words: "is above", many: "are above", compare: (found, value) => found > value },
  { operator: "<", words: "is below", many: "are below", compare: (found, value) => found < value },
  { operator: ">=", words: "is at least", many: "are at least", compare: (found, value) => found >= value },
  { operator: "<=", words: "is at most", many: "are at most", compare: (found, value) => found <= value },
];

// The server takes an operator that it does not know for "is"
export const conditionOf = ({ operator }) =>
  CONDITIONS.find((condition) => condition.operator === operator) ?? CONDITIONS.find((condition) => condition.operator === "==");

const list = (value) => (Array.isArray(value) ? value : []);

// `count` facts that fit the condition of a goal, in words: '3 user names that contain "admin"'. Only 1 has the singular.
function describeFacts(goal, count) {
  const { operator, words, many } = conditionOf(goal);
  const condition = operator === "*" ? "" : ` that ${count === 1 ? words : many} "${goal.value}"`;
  return `${countFacts(count, goal.target)}${condition}`;
}

export const describeGoal = (goal) => `${goal.count > 1 ? "at least " : ""}${describeFacts(goal, goal.count)}`;

// Like float() of the server, NaN for a text that is no number
export function toNumber(value) {
  return /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(value) ? Number(value) : NaN;
}

// Like Goal._is_met_by of core: only numbers are above or below each other
function isMetBy(goal, found) {
  const { operator, compare } = conditionOf(goal);
  if (operator === "*") return true;
  if (found === null || found === undefined) return false;
  if (compare) return compare(toNumber(found), toNumber(goal.value));
  return operator === "in" ? String(found).includes(goal.value) : String(found) === goal.value;
}

// The values of a fact source count towards a goal too, except those with score 0
export function countInSource(goal, source) {
  return list(source?.facts).filter((fact) => fact.score > 0 && fact.trait === goal.target && isMetBy(goal, fact.value)).length;
}

// Which goals the values of a fact source meet: { texts, meetsAll }
export function readSource(objective, source) {
  const goals = objective.goals.map(({ goal }) => ({ goal, known: countInSource(goal, source) }));
  return {
    texts: [...new Set(goals.filter(({ known }) => known).map(({ goal, known }) => describeFacts(goal, known)))],
    meetsAll: goals.length > 0 && !objective.unreadable && !objective.goesOn && goals.every(({ goal, known }) => known >= goal.count),
  };
}

export function runsEveryStep({ goals, run_every_step }) {
  return run_every_step ?? (list(goals).length > 0 && goals.every(isEndless));
}

export const isDefault = (objective) => objective.name === DEFAULT_NAME && list(objective.goals).some(isEndless) && runsEveryStep(objective);

export const objectiveName = (objective) => (isDefault(objective) ? "Run Every Step (Default)" : objective.name || "(no name)");

// The values that count for a goal, each once
const readValues = (facts) => [...new Set(facts.map(({ value }) => String(value ?? "")))];

function readGoal(goal, index, goals, operation) {
  // In the same order as the goals
  const proof = operation?.progress?.goals?.[index];
  const facts = list(proof?.facts).filter(Boolean);
  const found = proof ? facts.length : goal.found;
  let state = Number.isInteger(found) ? `${found} of ${goal.count}` : "";
  if (goal.achieved) state = "Reached";
  // A server without progress stops checking at the first open goal
  else if (!state) state = goals.slice(0, index).every((other) => other?.achieved) ? "Not Reached" : "Not Known";
  else if (operation && isOver(operation)) state = `Not Reached, ${state}`;
  return { text: describeGoal(goal), state, isReached: Boolean(goal.achieved), values: readValues(facts) };
}

/*
 * What the pages show of an objective. `operation` adds how far it is.
 *   goals       those that can be read
 *   unreadable  how many cannot
 *   limits  { steps, minutes } as numbers, each only if there is one
 *   used    the same for what the operation has used, null if the server does not tell
 */
export function readObjective(objective, operation = null) {
  const goals = list(objective.goals);
  const hasOnlySteps = runsEveryStep(objective);
  const { max_steps, max_minutes } = objective.limits ?? {};
  const { progress } = operation ?? {};
  return {
    name: objectiveName(objective),
    purpose: isDefault(objective) ? "" : objective.description,
    // The server sends an empty text for limits that it cannot read
    canBeRead: !("limits" in objective) || Boolean(objective.limits),
    // A server that does not know limits takes an objective without goals for reached
    runsNothing: !goals.length && !hasOnlySteps,
    goesOn: !hasOnlySteps && goals.some(isEndless),
    isReached: goals.length > 0 && goals.every((goal) => goal?.achieved),
    goals: goals.flatMap((goal, index) => (isReadable(goal) && !isEndless(goal) ? [{ goal, ...readGoal(goal, index, goals, operation) }] : [])),
    unreadable: goals.filter((goal) => !isReadable(goal)).length,
    limits: { steps: max_steps, minutes: max_minutes },
    used: progress ? { steps: progress.steps_used, minutes: progress.minutes_used } : null,
  };
}
