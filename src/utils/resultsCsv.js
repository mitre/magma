import { toCsv } from "./csv";
import { CLEANUP, MARKS, STATES, markOf, stateOfMissing } from "./operationResults";

const COLUMNS = [
  "step", "name", "tactic", "technique", "values", "computer", "agent", "result", "reason",
  "taken by the agent", "finished", "found", "clean-up", "detection", "note", "evidence", "set by", "set at",
];

const joinValues = (values) => values.map(({ name, value }) => `${name} = ${value}`).join("; ");

function runCells(run) {
  const mark = run.detection ?? {};
  return [
    joinValues(run.values),
    run.host,
    run.paw,
    STATES[run.state].text,
    [run.reason, run.state !== "skipped" && run.decision && `${run.decision.text} by ${run.decision.by}`].filter(Boolean).join(". "),
    run.times.collected,
    run.times.finished,
    joinValues(run.found),
    run.started ? CLEANUP[run.cleanup] : "",
    run.started ? MARKS[markOf(run)] ?? "Not Recorded" : "",
    mark.note,
    [mark.evidence ?? []].flat().join("; "),
    mark.set_by,
    mark.set_at,
  ];
}

function rowsOf(label, { name, ability_id, attack, runs = [], not_run = [], set = [] }) {
  const start = [label, name ?? ability_id, attack.tactic, attack.technique_id];
  return [
    ...runs.map((run) => [...start, ...runCells(run)]),
    ...not_run.map((entry) => [...start, set.join("; "), entry.host, entry.paw, stateOfMissing(entry).text, entry.text]),
  ];
}

export function resultsToCsv(results) {
  const rows = [COLUMNS];
  results.steps.forEach((step) => {
    const stepRows = rowsOf(step.label, step);
    if (stepRows.length) rows.push(...stepRows);
    else rows.push([step.label, step.name ?? step.ability_id, step.attack.tactic, step.attack.technique_id, "", "", "", "Not Recorded"]);
  });
  results.other_runs.forEach((run) => rows.push(...rowsOf("", { ...run, runs: [run] })));
  return toCsv(rows.map((row) => COLUMNS.map((_, index) => row[index])));
}
