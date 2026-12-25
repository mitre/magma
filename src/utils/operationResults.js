/*
 * The results of an operation, as the Results view and its export show them.
 *
 * readOperation() builds them from the answer of GET /api/v2/operations/{id}, readSteps() from the answer of
 * GET /api/v2/operations/{id}/steps (core: app/api/v2/schemas/operation_steps_schemas.py), which only newer servers
 * have. src/tests/fixtures/operationResultsExamples.json holds both answers for every state, written by a test of core.
 * Both return:
 *
 *   missing     what this server does not record, as text
 *   steps       one entry for each step of the profile
 *     label     its place: 1, 2, 3a, 3b. The letters are the uses of one step (the same `group`)
 *     number    the first part of the label
 *     use       the letter of one of several uses, otherwise empty
 *     known     how the commands were matched: "recorded", "derived" or "ambiguous"
 *     runs      one entry for each command on one computer
 *     not_run   why there is no command, for each computer. `isPending` while there may still be one
 *     set       the values that the profile gives a step that has no command, because no command shows them
 *   other_runs  commands that belong to no step, or to a step that is not recorded
 *
 * A run without a `detection` field comes from a server that does not record marks.
 * With `detection: null` the server records them, but nobody has checked this command yet.
 *
 * `reason` says why a command did not work or did not run, `decision` who approved or skipped it.
 * `command` is the command as it ran, with its values. Only the operation holds it, so readSteps() takes that too.
 *
 * A server that records results (core: LinkSchema in app/objects/secondclass/c_link.py) also puts `decision`,
 * `exit_code`, `fail_reason` and `cleans` on every link of GET /api/v2/operations/{id}. readOperation() reads
 * each of them when the field is there, and says that a fact is not recorded only when it is not.
 */

import { nameSystems } from "./abilityUtil";
import { capitalize } from "./factNames";

export const STATES = {
  worked: { sign: "✓", text: "Worked", tone: "good" },
  failed: { sign: "✗", text: "Failed", tone: "bad" },
  timed_out: { sign: "✗", text: "Timed Out", tone: "bad" },
  no_answer: { sign: "?", text: "No Answer", tone: "bad" },
  running: { sign: "▶", text: "Running", tone: "busy" },
  queued: { sign: "…", text: "Queued", tone: "busy" },
  waiting: { sign: "…", text: "Waiting for Approval", tone: "wait" },
  skipped: { sign: "⊘", text: "Skipped", tone: "wait" },
  not_known: { sign: "?", text: "Not Known", tone: "wait" },
};

// For a computer that got no command of a step
export const NOT_RUN = { sign: "⊘", text: "Not Run", tone: "wait" };
const NOT_STARTED = { sign: "…", text: "Not Started Yet", tone: "dim" };
export const stateOfMissing = ({ isPending }) => (isPending ? NOT_STARTED : NOT_RUN);

export const MARKS = { detected: "Detected", not_detected: "Not Detected", unknown: "Unknown" };

export const CLEANUP = {
  not_needed: "Not Needed",
  not_tried: "Not Tried",
  waiting: "Not Done Yet",
  done_not_checked: "Done, Not Checked",
  confirmed: "Confirmed",
  failed: "Failed",
  not_known: "Not Known",
};

// The codes a server records, for answers without a text
const REASONS = {
  wrong_platform: "The ability does not support this system",
  no_rights: "The agent does not have the rights it needs",
  agent_lost: "The agent stopped answering",
  value_missing: "A value is missing",
  value_blocked: "All values are blocked by a rule",
  no_command: "The ability has no command for this system",
  condition_not_met: "A condition is not met",
  too_visible: "More visible than allowed",
  discarded: "Somebody decided not to run it",
  already_done: "Already done on another computer",
  ability_not_found: "This ability is not on the server",
  stopped_early: "The operation stopped before this step",
  outside_limits: "Outside the limits of the objective",
  exit_code: "The command reported an error",
  // "Timed Out" says it
  timeout: "",
  parser: "The output shows that it failed",
};

// Where a value came from, for values that no step found
const ORIGINS = {
  profile: "This Step",
  start: "Fact Source",
  imported: "Added Later",
  user: "Typed In",
  default: "Default",
};
const NO_ORIGIN = "Not Recorded";
const FACT_ORIGINS = { SEEDED: "start", IMPORTED: "imported", USER: "user" };

export const isOver = (operation) => ["finished", "out_of_time"].includes(operation.state);
const canStillStart = (operation) => !["cleanup", "finished", "out_of_time"].includes(operation.state);
const RAN = ["worked", "failed", "timed_out"];
// The planner tries such a step again after each command, because another step may find the value
const CAN_CHANGE = ["value_missing", "value_blocked", "condition_not_met"];

const list = (value) => (Array.isArray(value) ? value : []);
const has = (link, field) => Object.hasOwn(link, field);
// An empty chain tells nothing about the server, so it does not count as recording the field
const recordsAll = (links, field) => links.length > 0 && links.every((link) => has(link, field));

function wordsFor(words, code, missing = "") {
  if (!code) return missing;
  return Object.hasOwn(words, code) ? words[code] : String(code);
}

const DECISIONS = { approved: "Approved", discarded: "Skipped" };

// A decision as core stores it: { state, set_by, set_by_type, set_at }. Without set_by it names nobody.
function readDecision(decision) {
  if (!decision?.set_by) return null;
  return { text: wordsFor(DECISIONS, decision.state, "Decided"), by: nameUser(decision), at: decision.set_at };
}

export const nameUser = ({ set_by, set_by_type }) => `${set_by}${set_by_type === "api_key" ? " (API key)" : ""}`;

// Why somebody skipped a command is not recorded, only who did
const skippedBy = (decision) => (decision?.set_by ? `By ${nameUser(decision)}` : REASONS.discarded);

const foundBy = (step) => (step ? `Step ${step.label}` : "Other Command");

function letter(index) {
  return index < 26 ? String.fromCharCode(97 + index) : `-${index + 1}`;
}

// Steps next to each other with the same group and ability are uses of one step
function addLabels(steps) {
  const isUse = (step, other) => Boolean(step.group) && step.group === other?.group && step.ability_id === other.ability_id;
  let number = 0;
  let use = 0;
  steps.forEach((step, index) => {
    const isFirst = !isUse(step, steps[index - 1]);
    if (isFirst) number += 1;
    use = isFirst ? 0 : use + 1;
    step.number = number;
    step.use = !isFirst || isUse(step, steps[index + 1]) ? letter(use) : "";
    step.label = `${number}${step.use}`;
  });
  return steps;
}

// The uses of one step together: [[step]]
export const groupUses = (steps) => groupBy(steps, ({ number }) => number);

// The values that the profile gives a step without a command. For the systems of its computers, if it has some for these.
function readSet({ runs, not_run, values }, operation, hide = (value) => value) {
  if (runs.length) return [];
  const paws = not_run.map(({ paw }) => paw);
  const systems = list(operation.host_group).filter(({ paw }) => paws.includes(paw)).map(({ platform }) => String(platform).toLowerCase());
  const all = Object.entries(values ?? {});
  const own = all.filter(([system]) => systems.includes(system.toLowerCase()));
  const facts = (own.length ? own : all).flatMap(([, facts]) => list(facts));
  return [...new Set(facts.map(({ trait, value }) => `${trait} = ${hide(String(value ?? ""), trait)}`))];
}

/* ---- Today's answer ---- */

function readAttack(ability) {
  const { tactic, technique_id, technique_name } = ability ?? {};
  return { tactic, technique_id, technique_name };
}

function readProfile(adversary, abilities) {
  return addLabels(
    list(adversary?.atomic_ordering).map((item, index) => {
      const isPlain = typeof item === "string";
      const ability_id = isPlain ? item : item?.ability_id;
      const metadata = (!isPlain && item?.metadata) || {};
      const ability = abilities.find((known) => known.ability_id === ability_id);
      return {
        key: index,
        // The server uses the position for a step without an id
        step_id: isPlain ? undefined : metadata.step_id ?? `#${index + 1}`,
        group: metadata.group,
        ability_id,
        values: metadata.executor_facts ?? {},
        name: ability?.name,
        attack: readAttack(ability),
        runs: [],
        not_run: [],
      };
    })
  );
}

const NO_REASON = "See its output";
const NOT_RECORDED = "Reason not recorded";
const NO_ANSWER = "The operation ended before the agent answered";
const notTaken = (status) => (status === -1 ? "Nobody approved it before the end" : "The agent did not take it before the end");

// Why a finished command failed or timed out. Today's server does not say.
function failureReason(link, state) {
  if (!has(link, "fail_reason")) return state === "failed" ? NO_REASON : "";
  return withExitCode(state, link.fail_reason, wordsFor(REASONS, link.fail_reason, state === "failed" ? NO_REASON : ""), link.exit_code);
}

// The code of an error says it alone
function withExitCode(state, code, reason, exitCode) {
  if (state !== "failed" || !exitCode) return reason;
  return [code === "exit_code" ? "" : reason, `Exit code ${exitCode}`].filter(Boolean).join(". ");
}

const hasLostAgent = (link) => link.status === -4 || (!link.finish && link.fail_reason === "agent_lost");

// The state, and why
function linkState(link, hasEnded) {
  // At the end nobody waits any more for the output to be read
  if (link.finish || hasEnded) {
    const state = { 0: "worked", 1: "failed", 124: "timed_out" }[link.status];
    if (state) return [state, failureReason(link, state)];
  }
  // Once an agent has taken a command, nobody can take it back
  if (link.status === -2 && !link.collect) {
    if (link.refused) return ["skipped", REASONS.outside_limits];
    return ["skipped", skippedBy(link.decision)];
  }
  if (link.status === -5) return ["skipped", REASONS.too_visible];
  if (hasLostAgent(link)) {
    return [link.collect ? "no_answer" : "skipped", REASONS.agent_lost];
  }
  if (link.finish) return ["not_known", `The agent answered with status ${link.status}`];
  if (link.status === -1) return hasEnded ? ["skipped", notTaken(link.status)] : ["waiting", ""];
  if (link.collect) return hasEnded ? ["no_answer", NO_ANSWER] : ["running", ""];
  return hasEnded ? ["skipped", notTaken(link.status)] : ["queued", ""];
}

// A command started when an agent took it. Before that nothing ran, so there is nothing to detect.
const hasStarted = (state, collected) => RAN.includes(state) || Boolean(collected);

// A clean-up made by a server that records it names the commands it cleans
const namesItsCommands = (cleanup) => list(cleanup.cleans).length > 0;

function cleanupState(own, hasEnded, isGuess = false) {
  const states = own.map((other) => linkState(other, hasEnded)[0]);
  if (states.some((state) => state === "failed" || state === "timed_out")) return "failed";
  if (isGuess || own.some(hasLostAgent) || states.some((state) => ["no_answer", "not_known"].includes(state))) return "not_known";
  if (states.includes("skipped")) return "not_tried";
  return states.every((state) => state === "worked") ? "done_not_checked" : "waiting";
}

function linkCleanup(link, chain, hasEnded) {
  const commands = list(link.executor?.cleanup).filter(Boolean);
  if (link.refused || !commands.length) return "not_needed";
  const cleanups = chain.filter((other) => other.cleanup && other.paw === link.paw);
  if (!cleanups.length) return hasEnded ? "not_tried" : "waiting";
  if (cleanups.every(namesItsCommands)) {
    const own = cleanups.filter((other) => other.cleans.includes(link.id));
    return own.length ? cleanupState(own, hasEnded) : hasEnded ? "not_tried" : "waiting";
  }
  // Otherwise a clean-up does not say which command it cleans, and equal ones run only once
  const isSame = (other) => other.ability?.ability_id === link.ability?.ability_id && other.step_id === link.step_id;
  if (chain.filter((other) => !other.cleanup && other.paw === link.paw && isSame(other)).length > 1) return "not_known";
  const own = cleanups.filter(isSame);
  return cleanupState(own, hasEnded, own.length < commands.length);
}

// The values that the fact source of the operation held at its start. A value that came later is only marked as imported.
function findGiven(operation) {
  const known = new Set(list(operation.source?.facts).map((fact) => `${fact.trait} ${fact.value}`));
  return (fact) => fact.source !== operation.id && known.has(`${fact.trait} ${fact.value}`);
}

function linkValue(fact, link, step, labelOf, isGiven) {
  const name = fact.trait ?? fact.name;
  const value = String(fact.value ?? "");
  const own = list(step?.values[link.executor?.platform]).find((given) => given?.trait === name);
  let from = wordsFor(ORIGINS, FACT_ORIGINS[fact.origin_type]);
  if (own && String(own.value) === value) from = ORIGINS.profile;
  else if (isGiven(fact)) from = ORIGINS.start;
  // The first link is the one that found it
  else if (fact.origin_type === "LEARNED") from = labelOf(fact.links?.[0]);
  return { name, value, from: from || NO_ORIGIN };
}

// Core keeps line breaks out of the commands of an operation, but not out of the one of an ability
const inOneLine = (command) => String(command ?? "").replace(/\r?\n/g, "");

/*
 * The command as it ran, before it was obfuscated. When a person edits a command before approving it, core changes `command`
 * and the executor, and `plaintext_command` stays what it was. Only `command` has the id that core fills in last.
 */
function readCommand(link) {
  const { id, command, plaintext_command: plain } = link;
  if (!plain || command === plain || command === inOneLine(link.executor?.command)) return command ?? "";
  return plain.replaceAll("#{origin_link_id}", () => id);
}

function readLink(link, chain, hasEnded) {
  const [state, reason] = linkState(link, hasEnded);
  return {
    link_id: link.id,
    paw: link.paw,
    host: link.host,
    name: link.ability?.name,
    ability_id: link.ability?.ability_id,
    attack: readAttack(link.ability),
    state,
    reason,
    decision: readDecision(link.decision),
    command: readCommand(link),
    started: hasStarted(state, link.collect),
    times: { planned: link.decide, collected: link.collect, finished: link.finish },
    found: list(link.facts).map((fact) => ({ name: fact.trait ?? fact.name, value: String(fact.value ?? "") })),
    cleanup: linkCleanup(link, chain, hasEnded),
    ...("detection" in link && { detection: link.detection }),
  };
}

const NO_STEP = "Not from a step of the profile";

function findStep(link, steps) {
  if (link.step_id) {
    const step = steps.find((candidate) => candidate.step_id === link.step_id);
    return step ? { step, known: "recorded" } : { note: "The profile does not list the step of this command" };
  }
  // A server that records steps leaves the id out for steps that are a plain ability id
  const isCandidate = (step) => step.ability_id === link.ability?.ability_id && !("step_id" in link && step.step_id);
  const candidates = steps.filter(isCandidate);
  if (candidates.length === 1) return { step: candidates[0], known: "derived" };
  if (!candidates.length) return { note: NO_STEP };
  const labels = candidates.map((step) => step.label).join(", ");
  return { note: `The profile uses this ability in the steps ${labels}. Which one this was is not recorded`, candidates };
}

// `abilities` give a name to the steps that have no command
export function readOperation(operation, abilities = []) {
  const chain = list(operation.chain);
  const commands = chain.filter((link) => !link.cleanup);
  const hasEnded = isOver(operation);
  const steps = readProfile(operation.adversary, abilities);
  const other_runs = [];
  const places = new Map(commands.map((link) => [link.id, findStep(link, steps)]));
  const labelOf = (linkId) => (places.has(linkId) ? foundBy(places.get(linkId).step) : "");
  const isGiven = findGiven(operation);

  commands.forEach((link) => {
    const { step, known, note, candidates } = places.get(link.id);
    const run = readLink(link, chain, hasEnded);
    run.values = list(link.used).map((fact) => linkValue(fact, link, step, labelOf, isGiven));
    candidates?.forEach((candidate) => Object.assign(candidate, { known: "ambiguous", name: run.name, attack: run.attack }));
    if (!step) return other_runs.push({ ...run, note });
    step.runs.push(run);
    step.known = known;
    // As it was at the time of the run
    step.name = run.name ?? step.name;
    step.attack = run.attack;
  });

  const isPending = canStillStart(operation);
  const text = isPending ? "" : NOT_RECORDED;
  steps.forEach((step) => {
    if (step.known === "ambiguous") return;
    step.known ??= step.step_id ? "recorded" : "derived";
    step.not_run = list(operation.host_group)
      .filter((agent) => !step.runs.some((run) => run.paw === agent.paw))
      .map(({ paw, host }) => ({ paw, host, text, isPending }));
    if (!step.runs.length && !step.not_run.length) step.not_run.push({ text, isPending });
  });
  steps.forEach((step) => (step.set = readSet(step, operation)));

  const missing = ["reasons for no command"];
  if (!recordsAll(chain, "decision")) missing.push("approvals");
  const cleanups = chain.filter((link) => link.cleanup);
  if (!recordsAll(chain, "cleans") || !cleanups.every(namesItsCommands)) missing.push("clean-up of each command");
  if (steps.some((step) => step.known === "ambiguous")) missing.unshift("step of each command");
  if (commands.some((link) => !("detection" in link))) missing.push("detection");
  return { missing, steps, other_runs };
}

/* ---- The answer of GET /api/v2/operations/{id}/steps ---- */

// States of the answer that this view shows as a state with a reason
const STATES_WITH_REASON = { agent_lost: "no_answer", discarded: "skipped", too_visible: "skipped" };

function runState({ state }, isCollected) {
  if (state === "agent_lost" && !isCollected) return "skipped";
  const shown = wordsFor(STATES_WITH_REASON, state);
  return Object.hasOwn(STATES, shown) ? shown : "not_known";
}

function runReason({ state, reason, status }) {
  // While its output is read, a command that failed is still running
  if (["waiting", "queued", "running"].includes(state)) return "";
  if (state === "skipped" && reason === "stopped_early") return notTaken(status);
  if (!reason && state === "failed") return NO_REASON;
  if (!reason && state === "no_answer") return NO_ANSWER;
  return wordsFor(REASONS, reason ?? (Object.hasOwn(STATES_WITH_REASON, state ?? "") && state));
}

const SECRET = "(secret)";

/*
 * Every text without the secret values. Core puts an escape sign before some letters of a value when it fills in a command
 * (escape_ref in app/objects/secondclass/c_fact.py), so there may be one before each letter.
 */
export function hideSecrets(text, secrets) {
  return [...secrets]
    .filter(Boolean)
    .sort((one, other) => other.length - one.length)
    .reduce((shown, secret) => {
      const letters = [...secret].map((letter) => letter.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&"));
      return shown.replace(new RegExp(letters.map((letter) => `[\\\\^\`]?${letter}`).join(""), "g"), () => SECRET);
    }, text);
}

// The secret values of a command: as the answer tells them, or by their names in the operation if it keeps them back
function findSecrets(run, link) {
  const names = list(run.values).filter(({ secret }) => secret).map(({ name }) => name);
  const told = list(run.values).filter(({ secret, value }) => secret && value).map(({ name, value }) => ({ name, value }));
  const used = list(link?.used).map((fact) => ({ name: fact.trait ?? fact.name, value: fact.value })).filter(({ name }) => names.includes(name));
  const values = [...told, ...used].map(({ name, value }) => ({ name, value: String(value ?? "").trim() })).filter(({ value }) => value);
  return { names, values };
}

// A command whose secrets cannot all be found is a secret itself
function hideInCommand(command, { names, values }, secrets) {
  const isKnown = names.every((name) => values.some((secret) => secret.name === name));
  return isKnown && values.every(({ value }) => hideSecrets(command, [value]) !== command) ? hideSecrets(command, secrets) : command && SECRET;
}

function readRun(run, labelOf, links, secrets) {
  const result = run.result ?? {};
  const state = runState(result, run.times?.collected);
  const reason = result.state === "discarded" ? skippedBy(run.decision) : withExitCode(state, result.reason, runReason(result), result.exit_code);
  const link = links.get(run.link_id);
  return {
    link_id: run.link_id,
    paw: run.paw,
    host: run.host,
    state,
    reason: state === "not_known" && result.state ? String(result.state) : reason,
    decision: readDecision(run.decision),
    command: link ? hideInCommand(readCommand(link), findSecrets(run, link), secrets) : "",
    started: hasStarted(state, run.times?.collected),
    times: run.times ?? {},
    values: list(run.values).map((value) => ({
      name: value.name,
      value: value.secret ? SECRET : String(value.value ?? ""),
      from: (value.from === "step" ? labelOf(value) : wordsFor(ORIGINS, value.from)) || NO_ORIGIN,
    })),
    found: list(run.found).map(({ name, value }) => ({ name, value: hideSecrets(String(value ?? ""), secrets) })),
    cleanup: Object.hasOwn(CLEANUP, run.cleanup?.state ?? "") ? run.cleanup.state : "not_known",
    ...("detection" in run && { detection: run.detection }),
    history: list(run.detection_history),
  };
}

// `operation` is the same operation from the other call. It holds the commands.
export function readSteps(answer, operation = {}) {
  const links = new Map(list(operation.chain).map((link) => [link.id, link]));
  const runs = [...list(answer.steps).flatMap((step) => list(step.runs)), ...list(answer.other_runs)];
  const secrets = new Set(runs.flatMap((run) => findSecrets(run, links.get(run.link_id)).values.map(({ value }) => value)));
  const secretNames = new Set(runs.flatMap((run) => findSecrets(run, links.get(run.link_id)).names));
  const hide = (value, name) => (secretNames.has(name) ? SECRET : hideSecrets(value, secrets));
  const read = (run) => readRun(run, labelOf, links, secrets);
  const steps = addLabels(
    list(answer.steps).map((step, index) => ({
      key: index,
      step_id: step.step_id,
      group: step.group,
      ability_id: step.ability_id,
      name: step.name,
      attack: step.attack ?? {},
      known: step.step_known ?? "recorded",
    }))
  );
  // The step that a command stands in. A step that is a plain ability id has no id of its own.
  const places = new Map(list(answer.steps).flatMap(({ runs }, index) => list(runs).map((run) => [run.link_id, steps[index]])));
  list(answer.other_runs).forEach((run) => places.set(run.link_id, null));
  const labelOf = ({ step_id, link_id }) => {
    const step = places.get(link_id) ?? (step_id && steps.find((candidate) => candidate.step_id === step_id));
    return step || places.has(link_id) ? foundBy(step) : "Other Command";
  };
  steps.forEach((step, index) => {
    // The server names the ability once, at the step
    const { name, ability_id, attack } = step;
    step.runs = list(answer.steps[index].runs).map((run) => ({ ...read(run), name, ability_id, attack }));
    step.not_run = list(answer.steps[index].not_run).map((entry) => {
      const isNext = entry.code === "not_yet";
      const isPending = canStillStart(operation) && (isNext || (Boolean(operation.state) && CAN_CHANGE.includes(entry.code)));
      const text = isNext ? "" : nameSystems(entry.text ?? "") || wordsFor(REASONS, entry.code, NOT_RECORDED);
      // Without a code the server has no guess either
      const isGuess = entry.recorded === false && entry.code && text;
      return { paw: entry.paw, host: entry.host, text: isGuess ? `${text} (a guess)` : text, isPending };
    });
    // The commands of an ambiguous step stand below the steps
    if (step.known !== "ambiguous" && !step.runs.length && !step.not_run.length) {
      step.not_run.push({ text: NOT_RECORDED, isPending: false });
    }
    step.set = readSet({ ...step, values: answer.steps[index].values }, operation, hide);
  });
  const other_runs = list(answer.other_runs).map((run) => ({
    ...read(run),
    name: run.name,
    ability_id: run.ability_id,
    attack: run.attack ?? {},
    note: run.note || NO_STEP,
  }));
  const hasMarks = [...steps.flatMap((step) => step.runs), ...other_runs].every((run) => "detection" in run);
  return { missing: hasMarks ? [] : ["detection"], steps, other_runs, secrets };
}

/* ---- For both ---- */

// Until the steps are here, nobody knows which values are secret, nor why a command is missing. So these texts stay away.
export function holdBack(results) {
  const hold = (run) => ({ ...run, command: "", values: [], found: [] });
  const steps = results.steps.map((step) => ({ ...step, set: [], runs: step.runs.map(hold), not_run: step.not_run.map((entry) => ({ ...entry, text: "" })) }));
  return { ...results, isHeldBack: true, missing: [], steps, other_runs: results.other_runs.map(hold) };
}

export function allRuns(results) {
  return [...results.steps.flatMap((step) => step.runs), ...results.other_runs];
}

// The server says why it refused a mark
export const sayNotSaved = (error) => `Not Saved: ${error.response?.data?.error || error.message}`;

/*
 * What somebody else did since the page was loaded, if this change would undo it unseen. `mark` is the one on the server now.
 * A new tick always counts, because it says what is right. Taking a tick away says only that the old one was wrong.
 */
export function describeConflict(change, seen, mark) {
  const { state = "unknown", note = "" } = mark ?? {};
  const who = mark?.set_by ? nameUser(mark) : "Somebody";
  if ("note" in change) {
    if ([seen, change.note].includes(note)) return "";
    return note ? `${who} wrote "${note}"` : `${who} removed the note`;
  }
  const isUndone = change.state === "unknown" && ![seen, "unknown"].includes(state);
  return isUndone ? `${who} marked it ${wordsFor(MARKS, state)}` : "";
}

export function markOf(run) {
  if (run.detection === undefined) return "not_recorded";
  return Object.hasOwn(MARKS, run.detection?.state ?? "") ? run.detection.state : "unknown";
}

// Only commands that started. Unknown never counts as not detected.
export function countMarks(runs) {
  const marks = { detected: 0, not_detected: 0, unknown: 0, not_recorded: 0 };
  runs.filter((run) => run.started).forEach((run) => (marks[markOf(run)] += 1));
  return marks;
}

// The entries with the same words together: [[entry]]
function groupBy(entries, wordsOf) {
  const groups = new Map();
  entries.forEach((entry) => {
    const words = wordsOf(entry);
    if (!groups.has(words)) groups.set(words, []);
    groups.get(words).push(entry);
  });
  return [...groups.values()];
}

// How often each result is there: [{ text, tone, count }]. Each computer has its own.
export function sumUp(steps) {
  const all = steps.flatMap(({ runs, not_run, known }) => {
    const states = [...runs.map(({ state }) => STATES[state]), ...not_run.map(stateOfMissing)];
    return states.length || known !== "ambiguous" ? states : [STATES.not_known];
  });
  return [...Object.values(STATES), NOT_STARTED, NOT_RUN]
    .map(({ text, tone }) => ({ text, tone, count: all.filter((state) => state.text === text).length }))
    .filter(({ count }) => count);
}

const MOST_NAMED = 3;

/*
 * What the page says about a step before somebody opens its details:
 *
 *   technique  of the ability
 *   command    if every command is the same. Otherwise each line has its own
 *   set        the values of a step without a command
 *   lines      [{ sign, tone, text, place, reason, command, run }] one for each command, then one for each reason not to run
 *   isLonger   whether a line leaves out some of its computers
 */
export function describeStep({ attack, runs, not_run, known, set = [] }) {
  // Both are "auto-generated" for a command that somebody typed in
  const technique = capitalize([...new Set([attack?.technique_id, attack?.technique_name])].filter(Boolean).join(" "));
  const commands = new Set(runs.map(({ command }) => command));
  const isSame = commands.size === 1;
  const lines = runs.map((run) => ({
    ...STATES[run.state],
    place: run.host || run.paw,
    reason: run.reason,
    command: isSame ? "" : run.command,
    run,
  }));
  const groups = groupBy(not_run, ({ text, isPending }) => `${Boolean(isPending)} ${text}`);
  groups.forEach((same) => {
    const [{ text }] = same;
    const hosts = same.map(({ host, paw }) => host || paw).filter(Boolean);
    lines.push({ ...stateOfMissing(same[0]), place: hosts.length > MOST_NAMED ? `${hosts.length} Computers` : hosts.join(", "), reason: text });
  });
  if (known === "ambiguous" && !lines.length) lines.push({ ...STATES.not_known, reason: "See Other Commands" });
  return { technique, command: isSame ? [...commands][0] : "", set: set.join(", "), lines, isLonger: groups.some(({ length }) => length > MOST_NAMED) };
}

export function countResults(results) {
  const runs = allRuns(results);
  const states = {};
  runs.forEach((run) => (states[run.state] = (states[run.state] ?? 0) + 1));
  const isAmbiguous = (step) => step.known === "ambiguous" && !step.runs.length;
  const isStarted = (step) => step.runs.some((run) => run.started);
  // As the page numbers them: the uses of one step are one
  const steps = groupUses(results.steps);
  const started = steps.filter((uses) => uses.some(isStarted)).length;
  const notKnown = steps.filter((uses) => !uses.some(isStarted) && uses.some(isAmbiguous)).length;
  return {
    steps: steps.length,
    steps_started: started,
    steps_not_known: notKnown,
    steps_not_started: steps.length - started - notKnown,
    commands: runs.length,
    commands_started: runs.filter((run) => run.started).length,
    states,
    marks: countMarks(runs),
  };
}

// The commands a person can decide on now, from today's answer. During the clean-up only clean-ups can still run.
export function findWaiting(operation, results) {
  if (isOver(operation)) return [];
  const labels = new Map(results.steps.flatMap((step) => step.runs.map((run) => [run.link_id, step.label])));
  const commands = new Map(allRuns(results).map((run) => [run.link_id, run.command]));
  // The steps may be older than the operation. A clean-up is in no step, but its secrets are the ones of the commands.
  const isTold = (link) => link.cleanup || commands.has(link.id);
  const areAllTold = list(operation.chain).every(isTold);
  const canShow = (link) => !results.isHeldBack && (link.cleanup ? areAllTold : isTold(link));
  return list(operation.chain)
    .filter((link) => link.status === -1 && !link.finish && (link.cleanup || operation.state !== "cleanup"))
    .map((link) => ({
      link_id: link.id,
      name: link.ability?.name,
      host: link.host || link.paw,
      command: canShow(link) ? commands.get(link.id) || hideSecrets(readCommand(link), results.secrets ?? []) : "",
      is_cleanup: Boolean(link.cleanup),
      label: labels.get(link.id),
    }));
}
