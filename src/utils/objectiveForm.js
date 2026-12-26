import { capitalize } from "./factNames";
import { conditionOf, DEFAULT_NAME, findDefault, isEndless, isReadable, runsEveryStep, toNumber } from "./objective";

// The goal of the server's default objective: it cannot be reached, so every step runs
const EVERY_STEP = { target: "exhaustion", operator: "==", value: "complete", count: 2 ** 20 };

export const newGoal = () => ({ target: "", operator: "*", value: "", count: 1 });

export const isServerDefault = (objective) => Boolean(objective && findDefault([objective]));

/*
 * `objective` is null for a new one.
 *   stopWhen  "end" = after every step, "found" = as soon as all goals are reached, "" = not chosen yet
 *   goals     next to other goals, the one of the default objective means: go on after they are reached.
 *             A goal that cannot be read becomes an empty line, which has to be filled in or removed
 */
export function readForm(objective) {
  const goals = objective?.goals ?? [];
  let stopWhen = goals.length ? "found" : "";
  if (objective && runsEveryStep(objective)) stopWhen = "end";
  return {
    name: objective?.name ?? "",
    description: objective?.description ?? "",
    stopWhen,
    goals: goals.every(isEndless) ? [newGoal()] : goals.map((goal) => (isReadable(goal) ? { ...goal } : newGoal())),
    max_steps: objective?.limits?.max_steps ?? "",
    max_minutes: objective?.limits?.max_minutes ?? "",
  };
}

// The whole objective, because the server replaces it: limits that are not sent are removed.
// Fields that the form does not know stay as they are.
export function writeObjective(form, objective, knowsLimits) {
  const goals = form.goals.map((goal) => ({ ...goal, target: goal.target.trim(), value: String(goal.value).trim() }));
  const everyStep = objective && runsEveryStep(objective) ? objective.goals : [{ ...EVERY_STEP }];
  const sent = { ...objective, name: form.name.trim(), description: form.description.trim(), goals: form.stopWhen === "end" ? everyStep : goals };
  if (!knowsLimits) return sent;
  sent.limits = { ...objective?.limits };
  ["max_steps", "max_minutes"].forEach((name) => {
    if (form[name] === "") delete sent.limits[name];
    else sent.limits[name] = form[name];
  });
  return sent;
}

// The first thing that is missing, in words. Empty when the form can be saved.
export function checkForm({ name, stopWhen, goals }, objective) {
  if (!name.trim()) return "Give the objective a name.";
  // An older server finds the default objective by its name, so a second one could not be told apart
  if (name.trim() === DEFAULT_NAME && !isServerDefault(objective)) return `The server uses the name "${DEFAULT_NAME}" itself. Choose another one.`;
  if (!stopWhen) return "Choose when the operation should stop.";
  if (stopWhen === "end") return "";
  if (goals.every(isEndless)) return "Add something to find.";
  for (const [index, goal] of goals.entries()) {
    const say = (text) => (goals.length > 1 ? `Line ${index + 1}: ${text}` : capitalize(text));
    const { operator, words, compare } = conditionOf(goal);
    if (!goal.target.trim()) return say("choose what to find.");
    if (!Number.isInteger(goal.count) || goal.count < 1) return say("how many must be 1 or more.");
    if (operator !== "*" && !String(goal.value).trim()) return say('type a value, or choose "any value".');
    if (compare && !Number.isFinite(toNumber(goal.value))) return say(`"${words}" needs a number.`);
  }
  return "";
}
