import operationAnswer from "./fixtures/operationAnswer.json";
import recordedAnswer from "./fixtures/operationAnswerRecorded.json";
import examples from "./fixtures/operationResultsExamples.json";
import stepsAnswer from "./fixtures/stepsAnswer.json";
import {
  CLEANUP, MARKS, STATES, allRuns, countResults, describeStep, findWaiting, hideSecrets, readOperation, readSteps,
} from "@/utils/operationResults";

const copy = (value) => structuredClone(value);
// The answer of today's server, with changes: change(operation, chain)
const operationWith = (change) => {
  const operation = copy(operationAnswer);
  change(operation, operation.chain);
  return operation;
};
const runOf = (operation, linkId) => allRuns(readOperation(operation)).find((run) => run.link_id === linkId);
// The decisions as core stores them (state, set_by, set_by_type, set_at), from the core-made fixture
const decisionOf = (linkId) => copy(recordedAnswer.chain.find((link) => link.id === linkId).decision);

describe("today's answer", () => {
  test("puts each command to its step and leaves the clean-ups out", () => {
    const { steps, other_runs } = readOperation(operationAnswer);
    expect(steps.map((step) => [step.label, step.known, step.runs.map((run) => run.link_id)])).toEqual([
      ["1", "derived", ["l-101"]],
      ["2", "derived", ["l-102", "l-103"]],
      ["3", "derived", []],
    ]);
    expect(other_runs).toEqual([]);
  });

  test("does not guess why a step has no command", () => {
    const [step] = readOperation(operationAnswer).steps.slice(-1);
    expect(step.not_run).toEqual([{ paw: "abcdef", host: "lab-ws-01", text: "Reason not recorded", isPending: false }]);
    const running = readOperation(operationWith((operation) => (operation.state = "running")));
    expect(running.steps[2].not_run[0]).toMatchObject({ text: "", isPending: true });
  });

  test("names a step without a command only if the server knows the ability", () => {
    expect(readOperation(operationAnswer).steps[2].name).toBeUndefined();
    const abilities = [{ ability_id: "ab-list-folder", name: "List a folder", technique_id: "T1083" }];
    expect(readOperation(operationAnswer, abilities).steps[2]).toMatchObject({ name: "List a folder", attack: { technique_id: "T1083" } });
  });

  test("says that detection is not recorded, not that it is unknown", () => {
    const results = readOperation(operationAnswer);
    expect(allRuns(results).every((run) => !("detection" in run))).toBe(true);
    expect(countResults(results).marks).toEqual({ detected: 0, not_detected: 0, unknown: 0, not_recorded: 3 });
    expect(results.missing).toContain("detection");
  });

  test("shows a mark once the server gives one", () => {
    const operation = operationWith((_, chain) => chain.forEach((link) => (link.detection = null)));
    operation.chain[0].detection = { state: "detected", note: "Alert" };
    const results = readOperation(operation);
    expect(countResults(results).marks).toEqual({ detected: 1, not_detected: 0, unknown: 2, not_recorded: 0 });
    expect(results.missing).not.toContain("detection");
  });

  test("an ability used twice: says that the step is not recorded and picks none", () => {
    const results = readOperation(operationWith((operation) => operation.adversary.atomic_ordering.push("ab-marker")));
    const [, second, , fourth] = results.steps;
    [second, fourth].forEach((step) => expect(step).toMatchObject({ known: "ambiguous", name: "Write a marker file", runs: [], not_run: [] }));
    expect(results.other_runs.map((run) => run.link_id)).toEqual(["l-102", "l-103"]);
    expect(results.other_runs[0].note).toContain("steps 2, 4");
    expect(countResults(results)).toMatchObject({ steps: 4, steps_started: 1, steps_not_known: 2, steps_not_started: 1 });
    expect(results.missing[0]).toBe("step of each command");
  });

  test("with step ids, two uses of one ability keep their own commands and values", () => {
    const step = (step_id, value) => ({
      ability_id: "ab-marker",
      metadata: { step_id, group: "g", executor_facts: { linux: [{ trait: "remote.host.name", value }] } },
    });
    const operation = operationWith((operation, chain) => {
      operation.adversary.atomic_ordering = ["ab-find-names", step("s-a", "alpha"), step("s-b", "bravo"), "ab-list-folder"];
      chain.forEach((link) => (link.step_id = null));
      chain[1].step_id = chain[3].step_id = "s-a";
      chain[2].step_id = chain[4].step_id = "s-b";
    });
    const results = readOperation(operation);
    expect(results.steps.map((s) => [s.label, s.known, s.runs.map((run) => run.link_id)])).toEqual([
      ["1", "derived", ["l-101"]],
      ["2a", "recorded", ["l-102"]],
      ["2b", "recorded", ["l-103"]],
      ["3", "derived", []],
    ]);
    expect(results.steps.map((s) => [s.use, describeStep(s).command])).toEqual([
      ["", "cat /etc/hosts"], ["a", "touch /tmp/alpha"], ["b", "touch /tmp/bravo"], ["", ""],
    ]);
    expect(results.steps[1].runs[0].values[0].from).toBe("This Step");
    // Now each clean-up has one command it can belong to
    expect(results.steps[1].runs[0].cleanup).toBe("done_not_checked");
    expect(results.steps[2].runs[0].cleanup).toBe("failed");
  });

  test("a step without an id is found by its position", () => {
    const operation = operationWith((operation, chain) => {
      operation.adversary.atomic_ordering[1] = { ability_id: "ab-marker" };
      chain.forEach((link) => (link.step_id = link.id === "l-101" ? null : "#2"));
    });
    const [, step] = readOperation(operation).steps;
    expect([step.known, step.runs.map((run) => run.link_id)]).toEqual(["recorded", ["l-102", "l-103"]]);
  });

  test("a command from no step, or from a step that is gone, is still shown", () => {
    const { other_runs } = readOperation(
      operationWith((operation, chain) => {
        operation.adversary.atomic_ordering = ["ab-marker"];
        chain[1].step_id = "gone";
      })
    );
    expect(other_runs.map((run) => run.note)).toEqual([
      "Not from a step of the profile",
      "The profile does not list the step of this command",
    ]);
  });

  test("tells which step found a value", () => {
    expect(runOf(operationAnswer, "l-102").values).toEqual([{ name: "remote.host.name", value: "alpha", from: "Step 1" }]);
    const seeded = operationWith((_, chain) => (chain[1].used[0].origin_type = "SEEDED"));
    expect(runOf(seeded, "l-102").values[0].from).toBe("Fact Source");
    const nothing = operationWith((_, chain) => (chain[1].used[0].origin_type = null));
    expect(runOf(nothing, "l-102").values[0].from).toBe("Not Recorded");
  });

  test.each([
    // status, collected, finished, operation, state, started
    [0, true, true, "finished", "worked", true],
    [1, true, true, "finished", "failed", true],
    [124, true, true, "finished", "timed_out", true],
    [-3, false, false, "running", "queued", false],
    [-3, true, false, "running", "running", true],
    [-3, true, false, "out_of_time", "no_answer", true],
    [-3, false, false, "finished", "skipped", false],
    [-1, false, false, "running", "waiting", false],
    [-1, false, false, "finished", "skipped", false],
    [-2, false, false, "running", "skipped", false],
    [-5, false, false, "running", "skipped", false],
    [-4, false, false, "running", "skipped", false],
    [-4, true, false, "running", "no_answer", true],
    [7, true, true, "finished", "not_known", true],
  ])("status %i, collected %s, finished %s, operation %s: %s", (status, collected, finished, state, expected, started) => {
    const operation = operationWith((operation, [link]) => {
      operation.state = state;
      Object.assign(link, { status, collect: collected ? link.collect : "", finish: finished ? link.finish : null });
    });
    const run = runOf(operation, "l-101");
    expect(run).toMatchObject({ state: expected, started });
    expect(Boolean(run.reason)).toBe(!["worked", "timed_out", "queued", "running", "waiting"].includes(expected));
  });

  describe("clean-up", () => {
    const oneCommand = (change = () => {}) =>
      operationWith((operation, chain) => {
        // Only l-102 and its clean-up l-104
        operation.chain = chain.filter((link) => !["l-103", "l-105"].includes(link.id));
        change(operation, operation.chain.at(-1));
      });

    test("not needed without a clean-up command", () => {
      expect(runOf(operationAnswer, "l-101").cleanup).toBe("not_needed");
    });

    test("not known when two commands could own it", () => {
      expect(runOf(operationAnswer, "l-102").cleanup).toBe("not_known");
    });

    test("not known when an equal clean-up of another ability may have done it", () => {
      const operation = oneCommand((_, cleanup) => (cleanup.ability.ability_id = "ab-other"));
      expect(runOf(operation, "l-102").cleanup).toBe("not_known");
    });

    test.each([
      [{ status: 0 }, "done_not_checked"],
      [{ status: 1 }, "failed"],
      [{ status: 124 }, "failed"],
      [{ status: -2, collect: "", finish: null }, "not_tried"],
      [{ status: -4, finish: null }, "not_known"],
    ])("%o: %s", (link, expected) => {
      expect(runOf(oneCommand((_, cleanup) => Object.assign(cleanup, link)), "l-102").cleanup).toBe(expected);
    });

    test("without any clean-up: not done yet during the run, not tried after it", () => {
      const without = (state) =>
        oneCommand((operation) => {
          operation.chain.pop();
          operation.state = state;
        });
      expect(runOf(without("running"), "l-102").cleanup).toBe("waiting");
      expect(runOf(without("finished"), "l-102").cleanup).toBe("not_tried");
    });
  });

  test("an operation without a profile, chain or agents does not break", () => {
    expect(readOperation({ id: "x", state: "running" })).toMatchObject({ steps: [], other_runs: [] });
  });

  test("does not change the operation", () => {
    const operation = copy(operationAnswer);
    readOperation(operation);
    expect(operation).toEqual(operationAnswer);
  });
});

describe("the planned answer", () => {
  test("gives the counts of its own summary", () => {
    const { steps, commands_run, steps_skipped, detected, not_detected, unknown } = stepsAnswer.summary;
    expect(countResults(readSteps(stepsAnswer))).toMatchObject({
      steps,
      commands_started: commands_run,
      steps_not_started: steps_skipped,
      marks: { detected, not_detected, unknown, not_recorded: 0 },
    });
  });

  test("keeps marks, reasons, values and clean-up", () => {
    const { steps, missing } = readSteps(stepsAnswer);
    expect(missing).toEqual([]);
    const [first, second] = steps[1].runs;
    expect(first).toMatchObject({
      state: "worked",
      cleanup: "done_not_checked",
      values: [{ name: "remote.host.name", value: "alpha", from: "Step 1" }],
      detection: { state: "not_detected", note: "File log shows it, no alert", set_by: "dana" },
    });
    expect(first.history).toHaveLength(1);
    expect(second).toMatchObject({ state: "timed_out", reason: "", cleanup: "failed", detection: null });
    expect(steps[2].not_run).toEqual([{ paw: "abcdef", host: "lab-ws-01", text: "No value for host.file.path", isPending: false }]);
  });

  test("tells the same story as today's answer", () => {
    const outline = (results) => results.steps.map((step) => [step.label, step.runs.map((run) => [run.link_id, run.state, run.started, run.values, run.found])]);
    expect(outline(readSteps(stepsAnswer))).toEqual(outline(readOperation(operationAnswer)));
  });

  const stepsWith = (change) => {
    const answer = copy(stepsAnswer);
    change(answer.steps, answer);
    return readSteps(answer);
  };

  test("marks a guess of the server as a guess", () => {
    expect(stepsWith((steps) => (steps[2].not_run[0].recorded = false)).steps[2].not_run[0].text).toContain("a guess");
  });

  test("never shows a secret value", () => {
    const results = stepsWith((steps) => Object.assign(steps[1].runs[0].values[0], { value: "hunter2", secret: true }));
    expect(JSON.stringify(results)).not.toContain("hunter2");
  });

  test("words it does not know stay visible, and nothing breaks", () => {
    const results = stepsWith((steps, answer) => {
      steps[0].runs[0].result = { state: "constructor" };
      steps[0].runs[0].cleanup = { state: "toString" };
      steps[0].runs[0].detection = { state: "maybe" };
      steps[1].runs = undefined;
      steps[2].not_run = [{ code: "new_code" }];
      answer.other_runs = [{ link_id: "l-9" }];
    });
    const [run] = results.steps[0].runs;
    expect(run).toMatchObject({ state: "not_known", reason: "constructor", cleanup: "not_known" });
    expect(countResults(results).marks.unknown).toBe(1);
    expect(results.steps[1].not_run[0].text).toBe("Reason not recorded");
    expect(results.steps[2].not_run[0].text).toBe("new_code");
    expect(results.other_runs[0]).toMatchObject({ state: "not_known", note: "Not from a step of the profile" });
  });

  test("says who decided, from the decision as core stores it", () => {
    const results = stepsWith((steps) => {
      steps[0].runs[0].result = { state: "discarded" };
      steps[0].runs[0].decision = decisionOf("l-106");
      steps[0].runs[0].times = {};
      steps[1].runs[0].decision = decisionOf("l-102");
    });
    expect(results.steps[0].runs[0]).toMatchObject({
      state: "skipped",
      started: false,
      reason: "By red",
      decision: { text: "Skipped", by: "red", at: "2026-12-22T09:02:58Z" },
    });
    expect(results.steps[1].runs[0]).toMatchObject({
      reason: "", decision: { text: "Approved", by: "red (API key)", at: "2026-12-22T09:01:00Z" },
    });
    expect(results.steps[2].runs).toEqual([]);
  });

  test("a decision that names nobody says nothing about who", () => {
    const results = stepsWith((steps) => (steps[0].runs[0].decision = { state: "approved" }));
    expect(results.steps[0].runs[0]).toMatchObject({ reason: "", decision: null });
  });
});

// operationResultsExamples.json is written by a test of core
describe("the answer with the steps, as core gives it", () => {
  const notRun = (name) => readSteps(examples[name].steps).steps.map(({ not_run }) => not_run.map(({ text }) => text));
  const fromOf = (results, value) => allRuns(results).flatMap(({ values }) => values).find((used) => used.value === value).from;

  test("says why a command stands in no step", () => {
    expect(readSteps(examples.older.steps).other_runs.map(({ link_id, note }) => [link_id, note])).toEqual([
      ["command-2", "The profile uses this ability more than once. Which step this was is not recorded"],
      ["typed", "Not from a step of the profile"],
    ]);
  });

  test("does not say that an ambiguous step had no command, and calls only a guess a guess", () => {
    expect(readSteps(examples.older.steps).steps.map(({ known }) => known)).toEqual([
      "derived", "ambiguous", "ambiguous", "derived", "derived", "derived",
    ]);
    expect(notRun("older")).toEqual([
      [], [], [], ["Fact dependency not fulfilled (a guess)"], ["The reason is not recorded"], ["Ability not found (a guess)"],
    ]);
  });

  test("finds the step of a value by its command, because a plain ability has no step id", () => {
    const found = examples.ended.steps.steps[1].runs.flatMap(({ values }) => values).find(({ from }) => from === "step");
    expect(found.step_id).toBeNull();
    expect(fromOf(readSteps(examples.ended.steps), found.value)).toBe("Step 1");
    const elsewhere = copy(examples.ended.steps);
    elsewhere.other_runs = elsewhere.steps[0].runs.splice(0);
    expect(fromOf(readSteps(elsewhere), found.value)).toBe("Other Command");
    const gone = copy(examples.ended.steps);
    gone.steps[0].runs = [];
    expect(fromOf(readSteps(gone), found.value)).toBe("Other Command");
  });

  test("tells a value of the start from one that came later, also without the steps", () => {
    [readSteps(examples.ended.steps), readOperation(examples.ended.operation)].forEach((results) => {
      expect(fromOf(results, "/tmp/given")).toBe("Fact Source");
      expect(fromOf(results, "/tmp/later")).toBe("Added Later");
    });
  });

  test("says that a limit held a command or a step back", () => {
    const { steps, operation } = examples.limited;
    [readSteps(steps), readOperation(operation)].forEach((results) => {
      expect(results.steps[1].runs.map(({ state, reason }) => [state, reason])).toEqual(
        Array(2).fill(["skipped", "Outside the limits of the objective"])
      );
    });
    expect(notRun("limited")[2]).toEqual(Array(2).fill("The step limit of the objective is reached: 1."));
  });
});

describe("the answer of a server that records results on each link", () => {
  // operationAnswerRecorded.json: the operation of today's fixture, run by hand on core's own classes
  // (branch results-record): red approved each command, skipped step 3, and core made the clean-ups.
  const recordedWith = (change) => {
    const operation = copy(recordedAnswer);
    change(operation, new Map(operation.chain.map((link) => [link.id, link])));
    return operation;
  };

  test("says who approved or skipped each command", () => {
    const { steps } = readOperation(recordedAnswer);
    expect(steps.map((step) => step.runs.map((run) => [run.link_id, run.state, run.reason, run.decision.by, run.decision.at]))).toEqual([
      [["l-101", "worked", "", "red", "2026-12-22T09:00:20Z"]],
      [
        ["l-102", "worked", "", "red (API key)", "2026-12-22T09:01:00Z"],
        ["l-103", "timed_out", "", "red", "2026-12-22T09:01:40Z"],
      ],
      [["l-106", "skipped", "By red", "red", "2026-12-22T09:02:58Z"]],
    ]);
  });

  test("a skipped command from before the server recorded decisions says that somebody did", () => {
    const operation = recordedWith((_, links) => (links.get("l-106").decision = null));
    expect(runOf(operation, "l-106").reason).toBe("Somebody decided not to run it");
  });

  test.each([
    // fail_reason, exit_code, reason
    ["exit_code", "2", "Exit code 2"],
    ["parser", "0", "The output shows that it failed. Exit code 0"],
    ["exit_code", null, "The command reported an error"],
    [null, null, "See its output"],
  ])("a failed command with fail_reason %s and exit code %s: %s", (fail_reason, exit_code, reason) => {
    const operation = recordedWith((_, links) => Object.assign(links.get("l-103"), { status: 1, fail_reason, exit_code }));
    expect(runOf(operation, "l-103")).toMatchObject({ state: "failed", reason, decision: { text: "Approved", by: "red" } });
  });

  test("a command whose agent stopped answering", () => {
    const operation = recordedWith((operation, links) => {
      operation.state = "running";
      Object.assign(links.get("l-103"), { status: -3, finish: null, exit_code: null, fail_reason: "agent_lost" });
    });
    expect(runOf(operation, "l-103")).toMatchObject({ state: "no_answer", reason: "The agent stopped answering" });
  });

  test("takes the clean-up of each command from `cleans`, not from a guess", () => {
    expect(runOf(recordedAnswer, "l-101").cleanup).toBe("not_needed");
    // Today's answer cannot tell these two apart (see "not known when two commands could own it")
    expect(runOf(recordedAnswer, "l-102").cleanup).toBe("done_not_checked");
    expect(runOf(recordedAnswer, "l-103").cleanup).toBe("failed");
    const merged = recordedWith((_, links) => {
      links.get("l-104").cleans = ["l-103"];
      links.get("l-105").cleans = ["l-103"];
    });
    expect(runOf(merged, "l-102").cleanup).toBe("not_tried");
    expect(runOf(merged, "l-103").cleanup).toBe("failed");
  });

  test("a clean-up made before the server recorded `cleans` falls back to the guess, and says so", () => {
    const operation = recordedWith((_, links) => (links.get("l-104").cleans = []));
    expect(runOf(operation, "l-102").cleanup).toBe("not_known");
    expect(readOperation(operation).missing).toContain("clean-up of each command");
  });

  test("lists as not recorded only what the server does not record", () => {
    expect(readOperation(recordedAnswer).missing).toEqual(["reasons for no command"]);
    expect(readOperation(operationAnswer).missing).toEqual([
      "reasons for no command",
      "approvals",
      "clean-up of each command",
      "detection",
    ]);
    expect(readOperation({ id: "x", state: "running", chain: [] }).missing).toContain("approvals");
  });

  test("tells the same story as the planned answer", () => {
    const steps = copy(stepsAnswer);
    steps.steps.flatMap((step) => step.runs).forEach((run) => (run.decision = decisionOf(run.link_id)));
    const outline = (results) =>
      results.steps.slice(0, 2).map((step) => step.runs.map((run) => [run.link_id, run.state, run.reason, run.cleanup, run.decision, run.command]));
    expect(outline(readOperation(recordedAnswer))).toEqual(outline(readSteps(steps, recordedAnswer)));
  });

  test("does not change the operation", () => {
    const operation = copy(recordedAnswer);
    readOperation(operation);
    expect(operation).toEqual(recordedAnswer);
  });
});

describe("waiting commands", () => {
  const waitingIn = (state) => {
    const operation = operationWith((operation, chain) => {
      operation.state = state;
      [chain[1], chain[3]].forEach((link) => Object.assign(link, { status: -1, collect: "", finish: null }));
    });
    return findWaiting(operation, readOperation(operation)).map((command) => command.link_id);
  };

  test("only commands that can still run", () => {
    expect(waitingIn("running")).toEqual(["l-102", "l-104"]);
    expect(waitingIn("cleanup")).toEqual(["l-104"]);
    expect(waitingIn("finished")).toEqual([]);
    expect(waitingIn("out_of_time")).toEqual([]);
  });
});

describe("the lines of a step", () => {
  const [, step] = readSteps(stepsAnswer, operationAnswer).steps;
  const [worked, timedOut] = step.runs;
  const describeWith = (more) => describeStep({ runs: [], not_run: [], ...more });
  const words = (more) => describeWith(more).lines.map(({ text, place, reason }) => [`${text}${place && ` on ${place}`}`, reason]);
  const on = (host, text) => ({ paw: `paw of ${host}`, host, text });

  test("one for each command, with its computer", () => {
    expect(words({ runs: [worked, { ...worked, host: "", reason: "" }, timedOut] })).toEqual([
      ["Worked on lab-ws-01", ""], ["Worked on abcdef", ""], ["Timed Out on lab-ws-01", ""],
    ]);
  });

  test("the command stands at the step if all are the same, otherwise at each line", () => {
    const { command, lines } = describeWith({ runs: [worked, worked] });
    expect([command, lines.map((line) => line.command)]).toEqual(["touch /tmp/alpha", ["", ""]]);
    const other = describeWith({ runs: [worked, timedOut] });
    expect([other.command, other.lines.map((line) => line.command)]).toEqual(["", ["touch /tmp/alpha", "touch /tmp/bravo"]]);
  });

  test("one for each reason not to run, with its computers", () => {
    expect(words({ runs: [worked], not_run: [on("a", "Needs Linux"), on("b", "Needs Linux"), on("", "Gone")] })).toEqual([
      ["Worked on lab-ws-01", ""], ["Not Run on a, b", "Needs Linux"], ["Not Run on paw of ", "Gone"],
    ]);
    expect(words({ not_run: [{ text: "", isPending: true, host: "a" }, { text: "Reason not recorded" }] })).toEqual([
      ["Not Started Yet on a", ""], ["Not Run", "Reason not recorded"],
    ]);
    const many = { not_run: ["a", "b", "c", "d"].map((host) => on(host, "Needs Linux")) };
    expect([words(many), describeWith(many).isLonger]).toEqual([[["Not Run on 4 Computers", "Needs Linux"]], true]);
  });
});

// Type: a step that may still run reads as if it were over, or the other way round. Core writes the reasons, the test takes
// all of them, with every state of an operation.
describe("a step without a command", () => {
  const reasons = Object.values(examples).flatMap(({ steps }) => steps.steps.flatMap(({ not_run }) => not_run)).filter(({ code }) => code);
  const codes = [...new Set(reasons.map(({ code }) => code))];
  const linesIn = (state, entry) => {
    const answer = { steps: [{ ability_id: "a", runs: [], not_run: [entry], values: {} }], other_runs: [] };
    return describeStep(readSteps(answer, { state, chain: [] }).steps[0]).lines.map(({ text, reason }) => [text, reason]);
  };

  test("core has as many reasons as before", () => expect(codes.length).toBeGreaterThanOrEqual(11));

  test.each(codes)("%s", (code) => {
    const entry = reasons.find((other) => other.code === code);
    const canChange = ["not_yet", "value_missing", "value_blocked", "condition_not_met"].includes(code);
    for (const state of ["running", "paused", "run_one_link", "cleanup", "out_of_time", "finished"]) {
      const [[text, reason]] = linesIn(state, entry);
      const isOpen = ["running", "paused", "run_one_link"].includes(state);
      expect([state, text]).toEqual([state, isOpen && canChange ? "Not Started Yet" : "Not Run"]);
      expect(reason === "").toBe(code === "not_yet");
    }
  });

  const use = (values, change = {}) => ({ ability_id: "a", group: "g", runs: [], not_run: [{ paw: "p", host: "h", code: "stopped_early", text: "Ended" }], values, ...change });
  const operation = { state: "finished", chain: [], host_group: [{ paw: "p", host: "h", platform: "linux" }] };
  const setIn = (step, { other_runs = [] } = {}) => readSteps({ steps: [step], other_runs }, operation).steps[0].set;
  const fact = (value, trait = "file.name") => ({ trait, value });

  test("shows the values set for the system of its computer, else all of them, each once", () => {
    expect(setIn(use({ Linux: [fact("/a"), fact(0, "n")], windows: [fact("C:\\a")] }))).toEqual(["file.name = /a", "n = 0"]);
    expect(setIn(use({ darwin: [fact("/a")], windows: [fact("/a"), fact("C:\\a")] }))).toEqual(["file.name = /a", "file.name = C:\\a"]);
    expect(setIn(use({}))).toEqual([]);
    expect(setIn(use(undefined))).toEqual([]);
  });

  test("shows no value that another command calls secret, by its name or by itself", () => {
    const run = { link_id: "l", values: [{ name: "my.key", value: "hunter2", secret: true }] };
    const set = setIn(use({ linux: [fact("other", "my.key"), fact("say hunter2"), fact("/a", "dir")] }), { other_runs: [run] });
    expect(set).toEqual(["my.key = (secret)", "file.name = say (secret)", "dir = /a"]);
  });
});

describe("the command as it ran", () => {
  const commandOf = (change) =>
    runOf(operationWith((_, chain) => Object.assign(chain[1], { command: "touch /tmp/alpha", plaintext_command: "touch /tmp/alpha", ...change })), "l-102").command;

  test.each([
    ["obfuscated: the readable one", { command: "eval \"$(echo dG91Y2g= | base64 --decode)\"" }, "touch /tmp/alpha"],
    ["edited before it was approved: the edited one", { command: "touch /tmp/edited", executor: { command: "touch\n /tmp/edited" } }, "touch /tmp/edited"],
    ["with its own id in it", { command: "x", plaintext_command: "echo #{origin_link_id}" }, "echo l-102"],
    ["an older server without the readable one", { plaintext_command: undefined }, "touch /tmp/alpha"],
    ["none at all", { command: undefined, plaintext_command: undefined }, ""],
  ])("%s", (_, change, expected) => expect(commandOf(change)).toBe(expected));

  test("comes from the operation also when the server knows the steps", () => {
    const commands = (results) => allRuns(results).map(({ command }) => command);
    expect(commands(readSteps(stepsAnswer, operationAnswer))).toEqual(["cat /etc/hosts", "touch /tmp/alpha", "touch /tmp/bravo"]);
    // The next answer of the operation brings a command that is not there yet
    expect(commands(readSteps(stepsAnswer, { chain: [] }))).toEqual(["", "", ""]);
  });
});

// Type: a value that the server calls secret is shown somewhere. Core writes a value into a command with a sign before
// some letters (escape_ref in app/objects/secondclass/c_fact.py), so the tests do the same.
describe("a secret value is nowhere in the results", () => {
  const SECRETS = ["hunter2", "a b$c", "x\\y\"z'", "(.*)+[1]", "^&|<>", "pä ss", "$&", "a-b/c"];
  const escapes = {
    none: (text) => text,
    sh: (text) => text.replace(/[\\ $#^&*|`><"'[\]{}?~%]/g, "\\$&"),
    psh: (text) => text.replace(/[`^()[\]|+%?$#&@><'" ]/g, "`$&"),
    cmd: (text) => text.replace(/[\^&<>| ?'"]/g, "^$&"),
  };
  // Each command and its clean-up use the value. The first command found it.
  function answersWith(secret, escape, { keepsBack = false, command } = {}) {
    const operation = copy(operationAnswer);
    const steps = copy(stepsAnswer);
    const written = escape(secret);
    Object.assign(operation, { state: "running" });
    operation.chain.slice(1).forEach((link) => {
      const text = command ?? `login --as me ${written} && echo done`;
      Object.assign(link, { command: text, plaintext_command: text, used: [{ trait: "my.secret", value: secret }] });
    });
    Object.assign(operation.chain[3], { status: -1, finish: null });
    steps.steps[1].runs.forEach((run) => (run.values = [{ name: "my.secret", secret: true, ...(!keepsBack && { value: secret }), from: "start" }]));
    steps.steps[0].runs[0].found = [{ name: "my.secret", value: secret }];
    return [steps, operation];
  }
  const cases = SECRETS.flatMap((secret) => Object.entries(escapes).map(([shell, escape]) => [secret, shell, escape]));

  test.each(cases)("%s, written for %s", (secret, _, escape) => {
    for (const keepsBack of [false, true]) {
      const [steps, operation] = answersWith(secret, escape, { keepsBack });
      const { secrets, ...results } = readSteps(steps, operation);
      expect(secrets.size).toBe(1);
      const all = [...results.steps[1].runs.map(({ command }) => command), ...findWaiting(operation, { ...results, secrets }).map(({ command }) => command)];
      expect(all).toEqual(Array(3).fill("login --as me (secret) && echo done"));
      expect(results.steps[0].runs[0].found).toEqual([{ name: "my.secret", value: "(secret)" }]);
      expect(JSON.stringify(results)).not.toContain(JSON.stringify(secret).slice(1, -1));
    }
  });

  test("a command in which it cannot be found is a secret itself", () => {
    const [steps, operation] = answersWith("hunter2", escapes.none, { command: "echo aHVudGVyMg==" });
    expect(readSteps(steps, operation).steps[1].runs[0].command).toBe("(secret)");
    const [kept, without] = answersWith("hunter2", escapes.none, { keepsBack: true });
    without.chain.forEach((link) => (link.used = []));
    expect(readSteps(kept, without).steps[1].runs[0].command).toBe("(secret)");
  });

  test("a long one takes no part of another away", () => {
    expect(hideSecrets("ab abc a", ["ab", "abc", ""])).toBe("(secret) (secret) a");
  });
});

test("each state has a word and a sign, not only a colour", () => {
  Object.values(STATES).forEach((state) => expect(state.sign && state.text).toBeTruthy());
  expect(new Set([...Object.values(STATES).map((state) => state.text)]).size).toBe(Object.keys(STATES).length);
  expect(Object.keys(MARKS)).toEqual(["detected", "not_detected", "unknown"]);
  expect(Object.values(CLEANUP).every(Boolean)).toBe(true);
});
