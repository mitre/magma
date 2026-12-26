import operationAnswer from "./fixtures/operationAnswer.json";
import recordedAnswer from "./fixtures/operationAnswerRecorded.json";
import stepsAnswer from "./fixtures/stepsAnswer.json";
import { readOperation, readSteps } from "@/utils/operationResults";
import { resultsToCsv } from "@/utils/resultsCsv";

// Reads a file in which each cell has quotes
function parse(csv) {
  const rows = [[]];
  for (const [, cell, end] of csv.matchAll(/"((?:[^"]|"")*)"(,|\r\n|$)/g)) {
    rows.at(-1).push(cell.replaceAll('""', '"'));
    if (end === "\r\n") rows.push([]);
  }
  const [columns, ...lines] = rows;
  return lines.map((line) => Object.fromEntries(columns.map((column, index) => [column, line[index]])));
}

test("one line for each command and for each step without one", () => {
  const lines = parse(resultsToCsv(readSteps(stepsAnswer)));
  expect(lines.map((line) => [line.step, line.result, line.reason, line.detection])).toEqual([
    ["1", "Worked", "", "Detected"],
    ["2", "Worked", "", "Not Detected"],
    ["2", "Timed Out", "", "Unknown"],
    ["3", "Not Run", "No value for host.file.path", ""],
  ]);
  expect(lines[0]).toMatchObject({ note: "Alert after 2 minutes", evidence: "ALERT-4711", "set by": "dana", technique: "T1018" });
  expect(lines[2]).toMatchObject({ values: "remote.host.name = bravo", "clean-up": "Failed", computer: "lab-ws-01" });
});

test("a step without a command keeps the values set in it, and may still start", () => {
  const answer = structuredClone(stepsAnswer);
  answer.steps[2].values = { linux: [{ trait: "file.name", value: "/tmp/a" }, { trait: "port", value: 80 }] };
  const last = (state) => parse(resultsToCsv(readSteps(answer, { ...operationAnswer, state }))).at(-1);
  expect(last("running")).toMatchObject({ values: "file.name = /tmp/a; port = 80", result: "Not Started Yet", reason: "No value for host.file.path" });
  expect(last("finished")).toMatchObject({ values: "file.name = /tmp/a; port = 80", result: "Not Run" });
});

test("today's server: detection is not recorded, not unknown", () => {
  const lines = parse(resultsToCsv(readOperation(operationAnswer)));
  expect(lines.map((line) => line.detection)).toEqual(["Not Recorded", "Not Recorded", "Not Recorded", ""]);
});

test("who approved a command stands next to why it failed", () => {
  const operation = structuredClone(recordedAnswer);
  Object.assign(operation.chain[2], { status: 1, fail_reason: "exit_code", exit_code: "2" });
  const lines = parse(resultsToCsv(readOperation(operation)));
  expect(lines.map((line) => [line.result, line.reason])).toEqual([
    ["Worked", "Approved by red"], ["Worked", "Approved by red (API key)"], ["Failed", "Exit code 2. Approved by red"], ["Skipped", "By red"],
  ]);
});

test("steps that share an ability stay in the file", () => {
  const operation = structuredClone(operationAnswer);
  operation.adversary.atomic_ordering.push("ab-marker");
  const lines = parse(resultsToCsv(readOperation(operation)));
  expect(lines.map((line) => [line.step, line.result])).toEqual([
    ["1", "Worked"], ["2", "Not Recorded"], ["3", "Not Run"], ["4", "Not Recorded"], ["", "Worked"], ["", "Timed Out"],
  ]);
});

test.each(["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1", "  =1", "\n@x", "＝1"])("%j is not a formula in any cell", (text) => {
  const answer = structuredClone(stepsAnswer);
  // Every text of the answer, wherever it goes
  const spoil = (value) => {
    if (Array.isArray(value)) return value.map(spoil);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, spoil(child)]));
    return typeof value === "string" ? text : value;
  };
  const lines = parse(resultsToCsv(readSteps(spoil(answer))));
  expect(lines).toHaveLength(4);
  const cells = lines.flatMap((line) => Object.values(line));
  expect(cells.filter((cell) => /^\s*[=+\-@＝]/.test(cell))).toEqual([]);
  expect(cells).toContain(text.replace(/[=+\-@＝]/, "'$&"));
});

test("quotes, commas and line breaks stay in their cell", () => {
  const answer = structuredClone(stepsAnswer);
  answer.steps[0].runs[0].detection.note = 'a "b", c\r\n=d';
  const lines = parse(resultsToCsv(readSteps(answer)));
  expect(lines).toHaveLength(4);
  expect(lines[0].note).toBe('a "b", c\r\n\'=d');
});
