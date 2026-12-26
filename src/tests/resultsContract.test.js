import { flushPromises, mount } from "@vue/test-utils";
import { vi } from "vitest";

// Written by core's tests/api/v2/test_operation_results_examples.py, which holds the same file. Never change it by hand.
import examples from "./fixtures/operationResultsExamples.json";
import OperationResults from "@/components/operations/results/OperationResults.vue";
import { CLEANUP, MARKS, NOT_RUN, STATES, allRuns, markOf, readOperation, readSteps } from "@/utils/operationResults";
import { resultsToCsv } from "@/utils/resultsCsv";
import { getShortTime } from "@/utils/utils";

const names = Object.keys(examples);
const entries = Object.values(examples);

// The objective stands above the results and has tests of its own
const OBJECTIVE = [".objective", ".limits", ".progress", ".stopped_because"];

// Fields that the page asks for and core does not send
const NOT_SENT = {
  ".steps.runs.values.secret": "core does not know which values are secret",
  ".other_runs.values.secret": "the same",
};

// Fields that core sends and the page does not show
const NOT_SHOWN = {
  ".summary": "the page counts what it shows",
  ".steps.detection_counts": "the page counts what it shows",
  ".operation": "the page has the operation itself, and compares only the id",
  ".steps.position": "the page numbers the uses of one step together",
  ".steps.runs.times.planned": "the page shows when the agent took the command and when it finished",
  ".steps.runs.times.started_on_host": "the same",
  ".steps.runs.cleanup.link_ids": "the state of the clean-up says enough",
  ".steps.not_run.first_at": "the reason is what counts",
  ".steps.not_run.last_at": "the same",
};

// The same answer, which notes every field that somebody reads or looks for
function track(value, seen, path = "") {
  if (typeof value !== "object" || value === null) return value;
  const isList = Array.isArray(value);
  const note = (field) => {
    // Vue, promises and JSON look for fields of their own
    if (!isList && typeof field === "string" && !field.startsWith("__v_") && !["then", "toJSON"].includes(field)) seen.add(`${path}.${field}`);
  };
  return new Proxy(value, {
    get(target, field, receiver) {
      note(field);
      const place = isList ? path : `${path}.${String(field)}`;
      return Object.hasOwn(target, field) ? track(target[field], seen, place) : Reflect.get(target, field, receiver);
    },
    has: (target, field) => (note(field), Reflect.has(target, field)),
    getOwnPropertyDescriptor: (target, field) => (note(field), Reflect.getOwnPropertyDescriptor(target, field)),
  });
}

function fieldsOf(value, path = "") {
  if (typeof value !== "object" || value === null) return [];
  if (Array.isArray(value)) return value.flatMap((entry) => fieldsOf(entry, path));
  return Object.entries(value).flatMap(([field, entry]) => [`${path}.${field}`, ...fieldsOf(entry, `${path}.${field}`)]);
}

async function show(operation, steps) {
  const $api = { get: vi.fn(() => (steps ? Promise.resolve({ data: steps }) : Promise.reject({ response: { status: 404 } }))), put: vi.fn() };
  const wrapper = mount(OperationResults, { props: { operation }, global: { provide: { $api } } });
  await flushPromises();
  for (const button of wrapper.findAll("button.details")) await button.trigger("click");
  wrapper.unmount();
}

const isBelow = (field, parents) => parents.some((parent) => field === parent || field.startsWith(`${parent}.`));
const unique = (fields) => [...new Set(fields)].filter((field) => !isBelow(field, OBJECTIVE)).sort();

describe("the page and core use the same names", () => {
  // Whatever the page looks for in an answer has to be there, and whatever is there reaches the page or has a reason not to.
  // The test finds the fields itself: it watches the page, its export and the readers while they work.
  test("in the answer with the steps", async () => {
    const seen = new Set();
    for (const { operation, steps } of entries) {
      await show(operation, track(steps, seen));
      resultsToCsv(readSteps(track(steps, seen), operation));
    }
    const sent = unique(entries.flatMap(({ steps }) => fieldsOf(steps)));
    // A command that belongs to no step is described like the others
    const like = (field) => field.replace(/^\.other_runs/, ".steps.runs");
    const known = new Set([...sent, ...sent.map((field) => field.replace(/^\.steps\.runs/, ".other_runs"))]);
    expect(sent.length).toBeGreaterThan(100);
    const missing = unique([...seen]).filter((field) => !known.has(field));
    expect(missing).toEqual(Object.keys(NOT_SENT).sort());
    const reached = new Set([...seen].map(like));
    const unread = unique(sent.map(like)).filter((field) => !reached.has(field));
    const reasons = Object.keys(NOT_SHOWN);
    expect(unread.filter((field) => !isBelow(field, reasons))).toEqual([]);
    // A reason that is not needed any more has to go
    expect(reasons.filter((reason) => !unread.some((field) => isBelow(field, [reason])))).toEqual([]);
  });

  test("in the operation itself, for a server without the steps", async () => {
    const seen = new Set();
    for (const { operation } of entries) {
      await show(track(operation, seen));
      resultsToCsv(readOperation(track(operation, seen)));
    }
    const sent = new Set(entries.flatMap(({ operation }) => fieldsOf(operation)));
    expect(seen.size).toBeGreaterThan(40);
    expect(unique([...seen]).filter((field) => !sent.has(field))).toEqual([]);
  });
});

describe("every state, reason and origin that core sends has words on the page", () => {
  test.each(names)("%s", (name) => {
    const withoutTexts = structuredClone(examples[name].steps);
    withoutTexts.steps.forEach((step) => step.not_run.forEach((entry) => delete entry.text));
    const { steps, other_runs } = withoutTexts;
    const results = readSteps(withoutTexts);
    const shown = allRuns(results);
    [...steps.flatMap(({ runs }) => runs), ...other_runs].forEach((run, index) => {
      const { state, reason, cleanup, values } = shown[index];
      expect(STATES[state] && state).not.toBe("not_known");
      expect(reason.split(". ")).not.toContain(run.result.reason ?? "no reason");
      expect(cleanup).toBe(run.cleanup.state);
      run.values.forEach(({ from }, place) => expect(values[place].from).not.toBe(from));
    });
    steps.forEach(({ not_run }, index) => {
      not_run.forEach(({ code }, place) => expect(results.steps[index].not_run[place].text).not.toMatch(code ? new RegExp(`^${code}`) : /guess/));
    });
  });
});

describe("both answers of core tell the same about each command", () => {
  test.each(names)("%s", (name) => {
    const { operation, steps } = examples[name];
    // An operation of an older version did not record the step and the clean-up of a command. Only the steps say so.
    const isRecorded = steps.steps.every(({ step_known }) => step_known === "recorded");
    const outline = (results) =>
      Object.fromEntries(allRuns(results).map(({ link_id, times, note, history, cleanup, ...run }) => [
        link_id, { ...run, collected: times.collected || null, finished: times.finished, ...(isRecorded && { cleanup, isPlaced: !note }) },
      ]));
    expect(outline(readOperation(operation))).toEqual(outline(readSteps(steps, operation)));
    const places = (results) => results.steps.map(({ label, runs }) => [label, isRecorded && runs.map(({ link_id }) => link_id)]);
    expect(places(readOperation(operation))).toEqual(places(readSteps(steps)));
  });
});

// Type: a value or a command is on the page before the server has said which values are secret. The test marks every value and
// command that the operation of core holds, wherever it stands, and looks for the marks.
describe("until the steps are here", () => {
  const NAMES = ["value", "command", "plaintext_command"];
  const MARK = /marked-\d+-/g;

  // The same operation with a mark in each value and command: [operation, marks of the values that the profile sets]
  function markAll(operation) {
    const marked = structuredClone(operation);
    let count = 0;
    const mark = (part) => Object.entries(part ?? {}).forEach(([name, value]) => {
      if (typeof value === "object") mark(value);
      else if (NAMES.includes(name) && value !== null) part[name] = `marked-${(count += 1)}-${value}`;
    });
    mark(marked);
    const sets = marked.adversary.atomic_ordering.flatMap((step) => Object.values(step.metadata?.executor_facts ?? {}).flat());
    return [marked, sets.map(({ value }) => value.match(MARK)[0])];
  }
  const marksOn = (wrapper) => wrapper.html().match(MARK) ?? [];

  test("no value and no command is on the page", async () => {
    const counts = { all: 0, set: 0 };
    for (const { operation } of entries) {
      // Without its commands every step shows the values set in it
      for (const chain of [operation.chain, []]) {
        const [marked, sets] = markAll({ ...operation, chain });
        let refuse;
        const $api = { get: vi.fn(() => new Promise((_, reject) => (refuse = reject))) };
        const wrapper = mount(OperationResults, { props: { operation: marked }, global: { provide: { $api } } });
        await flushPromises();
        for (const button of wrapper.findAll("button.details")) await button.trigger("click");
        expect(wrapper.findAll(".step").length).toBeGreaterThan(0);
        expect(marksOn(wrapper)).toEqual([]);
        // A server without the steps has no secret values either, so then all of them are there
        refuse({ response: { status: 404 } });
        await flushPromises();
        const shown = new Set(marksOn(wrapper));
        counts.all += shown.size;
        counts.set += sets.filter((mark) => shown.has(mark)).length;
        wrapper.unmount();
      }
    }
    // As many as today. Lower them only with a reason.
    expect(counts.all).toBeGreaterThanOrEqual(85);
    expect(counts.set).toBeGreaterThanOrEqual(25);
  });

  // Type: what somebody has reached with the keyboard is there, but has lost it, when the page fills up. Everything that the
  // keyboard reaches takes its turn, in the operations of core with the commands of every second step on one more computer.
  function addComputer({ operation, steps }) {
    const more = structuredClone({ operation, steps });
    const chosen = more.steps.steps.filter((_, index) => index % 2 === 0);
    const ids = chosen.flatMap(({ runs }) => runs.map(({ link_id }) => link_id));
    const other = { paw: "other-paw", host: "other-host" };
    more.operation.chain = more.operation.chain.flatMap((link) => (ids.includes(link.id) ? [link, { ...link, ...other, id: `other-${link.id}` }] : link));
    chosen.forEach((step) => (step.runs = step.runs.flatMap((run) => [run, { ...run, ...other, link_id: `other-${run.link_id}` }])));
    return more;
  }
  const REACHED = "button:enabled, input:enabled, a[href]";
  const describePlace = (element) => [
    element.closest(".step, .step-heading")?.querySelector(".place").textContent,
    element.closest("fieldset")?.querySelector("legend").textContent,
    element.getAttribute("aria-label") ?? (element.closest("label") ?? element).textContent.trim(),
  ].join("; ");

  // Without a command that an agent took there is nothing to reach
  const reachable = names.filter((name) => examples[name].operation.chain.some(({ collect }) => collect));
  test("there is enough to reach", () => {
    // As many as today. Lower it only with a reason.
    expect(reachable.length).toBeGreaterThanOrEqual(4);
  });

  let moves = 0;
  const cases = reachable.flatMap((name) => ["the steps", "that it has no steps"].map((what) => [name, what]));
  test.each(cases)("nothing loses the keyboard: %s, and the server sends %s", async (name, what) => {
    const { operation, steps } = addComputer(examples[name]);
    let count = 0;
    for (let index = 0, amount = 1; index < amount; index += 1) {
      let answer;
      const $api = { get: vi.fn(() => new Promise((resolve, reject) => (answer = { resolve, reject }))) };
      const wrapper = mount(OperationResults, { props: { operation }, global: { provide: { $api } }, attachTo: document.body });
      await flushPromises();
      const all = () => [...wrapper.element.querySelectorAll(REACHED)];
      amount = all().length;
      all()[index].focus();
      const reached = describePlace(document.activeElement);
      const focus = vi.spyOn(HTMLElement.prototype, "focus");
      if (what === "the steps") answer.resolve({ data: steps });
      else answer.reject({ response: { status: 404 } });
      await flushPromises();
      // Somebody may have scrolled away from it: the page stays where it is
      focus.mock.calls.forEach((options) => expect(options).toEqual([{ preventScroll: true }]));
      moves += focus.mock.calls.length;
      focus.mockRestore();
      // The steps may tell that a command belongs somewhere else
      if (all().map(describePlace).includes(reached)) {
        expect(describePlace(document.activeElement)).toBe(reached);
        count += 1;
      }
      wrapper.unmount();
    }
    expect(count).toBeGreaterThan(0);
  }, 30000);

  test("the keyboard was moved", () => {
    // As often as today. Lower it only with a reason.
    expect(moves).toBeGreaterThanOrEqual(53);
  });
});

// Type: something about a step that only the page of results knows is missing until somebody opens its details, or for good.
// The test takes every step, command, reason and mark from the answers of core.
describe("the lines of a step tell enough without its details", () => {
  let wrapper;

  async function open(operation, steps) {
    wrapper?.unmount();
    const $api = { get: vi.fn(() => (steps ? Promise.resolve({ data: steps }) : Promise.reject({ response: { status: 404 } }))) };
    wrapper = mount(OperationResults, { props: { operation }, global: { provide: { $api } } });
    await flushPromises();
  }
  const shorten = (part) => part.text().replace(/\s+/g, " ");
  const linesOf = ({ steps, other_runs }) => [...steps, ...other_runs.map((run) => ({ ...run, label: "", runs: [run], not_run: [] }))];
  const answers = names.flatMap((name) => {
    const { operation, steps } = examples[name];
    return [[`${name}, with the steps`, operation, steps], [`${name}, without the steps`, operation, undefined]];
  });
  const read = (operation, steps) => linesOf(steps ? readSteps(steps, operation) : readOperation(operation));

  afterAll(() => wrapper.unmount());

  test("the answers hold enough to look at", () => {
    const all = answers.flatMap(([, operation, steps]) => read(operation, steps));
    expect(all.length).toBeGreaterThanOrEqual(83);
    expect(all.flatMap(({ not_run }) => not_run).length).toBeGreaterThanOrEqual(43);
    expect(all.flatMap(({ not_run }) => not_run).filter(({ isPending }) => isPending).length).toBeGreaterThanOrEqual(2);
    expect(new Set(all.flatMap(({ runs }) => runs.map(({ state }) => state))).size).toBeGreaterThanOrEqual(8);
    expect(all.flatMap(({ runs }) => runs).filter(({ command }) => command).length).toBeGreaterThanOrEqual(46);
  });

  test.each(answers)("every step, command, computer, result and why it did not run or work: %s", async (_, operation, steps) => {
    await open(operation, steps);
    const expected = read(operation, steps);
    const shown = wrapper.findAll(".step");
    expect(shown).toHaveLength(expected.length);
    expected.forEach(({ label, use, name, ability_id, attack, runs, not_run }, index) => {
      const step = shown[index];
      const text = shorten(step);
      expect(text.startsWith(`${label && `Step ${label}`}${use ? "" : name ?? `Ability ${ability_id}`}`)).toBe(true);
      const technique = [attack.technique_id, attack.technique_name].filter(Boolean);
      // The heading above the uses of a step tells its name and technique
      technique.forEach((words) => expect(text.toLowerCase().split(words.toLowerCase())).toHaveLength(use ? 1 : 2));
      const lines = step.findAll(".line");
      runs.forEach(({ state, reason, cleanup, host, command, found }, place) => {
        const line = shorten(lines[place]);
        expect(line).toContain(`${STATES[state].text} on ${host}${reason && `: ${reason}`}`);
        expect(line.includes("Clean-Up Failed")).toBe(cleanup === "failed");
        found.slice(0, 1).forEach(({ value }) => expect(line).toContain(`Found: ${value}`));
        const own = lines[place].find("code");
        expect((own.exists() ? own : step.find(".what")).text()).toContain(command);
      });
      not_run.forEach(({ text: reason, host, isPending }) => {
        const line = lines.slice(runs.length).map(shorten).find((other) => other.includes(host ?? "") && other.includes(reason));
        expect(line).toMatch(isPending ? /Not Started Yet/ : /Not Run/);
      });
      if (!runs.length && !not_run.length) expect(text).toContain("Not Known: See Other Commands");
    });
  });

  test.each(answers)("the uses of one step stand below its name, technique and results, and nothing else does: %s", async (_, operation, steps) => {
    await open(operation, steps);
    const own = (group) => read(operation, steps).filter((step) => step.group && step.group === group);
    const groups = [...new Set(read(operation, steps).filter(({ use }) => use).map(({ group }) => group))];
    const headings = wrapper.findAll(".step-heading");
    expect(headings).toHaveLength(groups.length);
    groups.forEach((group, index) => {
      const [first] = own(group);
      const text = shorten(headings[index]);
      expect(text).toMatch(new RegExp(`^Step ${first.number}${first.name}`));
      expect(text).toContain([first.attack.technique_id, first.attack.technique_name].join(" "));
      const counts = {};
      own(group).flatMap(({ runs }) => runs).forEach(({ state }) => (counts[STATES[state].text] = (counts[STATES[state].text] ?? 0) + 1));
      Object.entries(counts).forEach(([words, count]) => expect(text).toContain(`${count} ${words}`));
      const uses = document.createElement("div");
      uses.innerHTML = headings[index].element.nextElementSibling.innerHTML;
      expect([...uses.querySelectorAll(".step .place")].map((place) => place.textContent)).toEqual(own(group).map(({ label }) => `Step ${label}`));
    });
  });

  // The test compares the uses of one ability in the profile as core sends it, whatever became of them. The profile gives them a
  // group, or not: a row that somebody adds has none.
  test("the values set in a step, so that no two uses of one ability look the same", async () => {
    let count = 0;
    let pairs = 0;
    for (const [, operation, steps] of answers) {
      for (const [hasGroups, hasRun] of [[true, true], [false, true], [true, false], [false, false]]) {
        const changed = structuredClone({ operation, steps });
        const profile = changed.steps?.steps ?? changed.operation.adversary.atomic_ordering;
        if (!hasGroups) profile.forEach((step) => [step, step.metadata].forEach((place) => place && delete place.group));
        if (!hasRun) changed.operation.chain = [];
        if (!hasRun && changed.steps) {
          const { paw, host } = operation.host_group[0];
          profile.forEach((step) => Object.assign(step, { runs: [], not_run: [{ paw, host, code: "stopped_early", text: "Ended", recorded: true }] }));
          changed.steps.other_runs = [];
        }
        await open(changed.operation, changed.steps);
        const uses = profile.map((step, index) => ({
          ability_id: step.ability_id ?? step,
          set: Object.values(step.values ?? step.metadata?.executor_facts ?? {}).flat().map(({ value }) => value),
          // Without the number
          line: shorten(wrapper.findAll(".step")[index]).replace(/^Step \d+([a-z]|-\d+)?/, ""),
        }));
        uses.forEach(({ ability_id, set, line }, index) => {
          set.forEach((value) => expect(line).toContain(value));
          count += set.length;
          uses.slice(0, index).filter((other) => other.ability_id === ability_id && other.set.join() !== set.join()).forEach((other) => {
            expect(line).not.toBe(other.line);
            pairs += 1;
          });
        });
      }
    }
    expect(count).toBeGreaterThanOrEqual(176);
    expect(pairs).toBeGreaterThanOrEqual(792);
  });

  test.each([1, 3, 4, 25])("what a command found, with %i values", async (amount) => {
    let count = 0;
    for (const [, operation, steps] of answers) {
      const changed = structuredClone({ operation, steps });
      const valuesOf = (id) => Array.from({ length: amount }, (_, index) => ({ name: "any.name", trait: "any.name", value: `${id}/${index}` }));
      changed.operation.chain.forEach((link) => (link.facts = valuesOf(link.id)));
      const runs = changed.steps ? [...changed.steps.steps.flatMap((step) => step.runs), ...changed.steps.other_runs] : [];
      runs.forEach((run) => (run.found = valuesOf(run.link_id)));
      await open(changed.operation, changed.steps);
      read(changed.operation, changed.steps).forEach((step, index) => {
        const more = amount > 3 ? ` and ${amount - 3} more` : "";
        const lines = wrapper.findAll(".step")[index].findAll(".line");
        step.runs.forEach(({ link_id }, place) => {
          const values = valuesOf(link_id).slice(0, 3).map(({ value }) => value).join(", ");
          expect(shorten(lines[place].find(".found"))).toBe(`Found: ${values}${more}`);
          count += 1;
        });
      });
    }
    expect(count).toBeGreaterThanOrEqual(64);
  });

  test("the computer, the times and who approved, on the line or in its details", async () => {
    const counts = { host: 0, paw: 0, times: 0, decision: 0 };
    for (const [, operation, steps] of answers) {
      for (const hasHosts of [true, false]) {
        const changed = structuredClone({ operation, steps });
        if (!hasHosts) {
          const all = [...changed.operation.chain, ...(changed.steps ? [...changed.steps.steps.flatMap(({ runs, not_run }) => [...runs, ...not_run]), ...changed.steps.other_runs] : changed.operation.host_group)];
          all.forEach((entry) => (entry.host = null));
        }
        await open(changed.operation, changed.steps);
        for (const button of wrapper.findAll("button.details")) await button.trigger("click");
        read(changed.operation, changed.steps).forEach(({ runs }, index) => {
          const step = wrapper.findAll(".step")[index];
          const lines = step.findAll(".line .result > p:first-child").map(shorten);
          const details = step.findAll(".more .command");
          expect(details).toHaveLength(runs.length);
          runs.forEach(({ host, paw, times, decision, link_id }, place) => {
            expect(Boolean(host)).toBe(hasHosts);
            expect(lines[place]).toMatch(new RegExp(` on ${host || paw}(:|$)`));
            const rows = Object.fromEntries(details[place].findAll("dt").map((term) => [term.text(), term.element.nextElementSibling]));
            const time = (at, until) => getShortTime(at, until ?? "", operation.start ?? "");
            expect([link_id, "Time" in rows]).toEqual([link_id, Boolean(times.collected)]);
            if (times.collected) {
              expect(rows.Time.querySelector("[aria-hidden]").textContent).toBe(time(times.collected, times.finished).short);
              expect(rows.Time.querySelector("[title]").title).toBe(time(times.collected, times.finished).full);
              counts.times += 1;
            }
            const words = ["Approved", "Skipped"].filter((word) => word in rows);
            expect(words).toEqual(decision ? [decision.text] : []);
            if (decision) {
              expect(rows[decision.text].textContent).toContain(decision.by);
              expect(rows[decision.text].textContent).toContain(time(decision.at).short);
              counts.decision += 1;
            }
            counts[host ? "host" : "paw"] += 1;
          });
        });
      }
    }
    expect(counts.host).toBeGreaterThanOrEqual(64);
    expect(counts.paw).toBeGreaterThanOrEqual(64);
    expect(counts.times).toBeGreaterThanOrEqual(92);
    expect(counts.decision).toBeGreaterThanOrEqual(96);
  });

  test("every mark, at its own command only", async () => {
    let count = 0;
    const ticks = () => wrapper.findAll("fieldset").map((pair) => pair.findAll("input").map((input) => input.element.checked));
    for (const [, operation, steps] of answers) {
      await open(operation, steps);
      const before = ticks();
      const ids = read(operation, steps).flatMap(({ runs }) => runs).filter((run) => run.started && markOf(run) !== "not_recorded").map(({ link_id }) => link_id);
      expect(ids).toHaveLength(before.length);
      for (const [index, id] of ids.entries()) {
        const state = ["detected", "not_detected", "unknown"][index % 3];
        const changed = structuredClone({ operation, steps });
        const runs = steps ? [...changed.steps.steps.flatMap((step) => step.runs), ...changed.steps.other_runs] : changed.operation.chain;
        const run = runs.find((candidate) => (candidate.link_id ?? candidate.id) === id);
        run.detection = { ...run.detection, state };
        await open(changed.operation, changed.steps);
        const expected = [...before];
        expected[index] = [state === "detected", state === "not_detected"];
        expect(ticks()).toEqual(expected);
        count += 1;
      }
    }
    expect(count).toBeGreaterThanOrEqual(46);
  }, 60000);
});

// Type: a label that the page writes itself does not start its words with capitals. The test takes the labels from the page
// and the words from the lists, whatever they are; sentences and texts of the server are left out.
test("labels have capital first letters", async () => {
  const labels = [...Object.values(STATES).map(({ text }) => text), ...Object.values(MARKS), ...Object.values(CLEANUP), NOT_RUN.text];
  for (const { operation, steps } of entries) {
    for (const answer of [steps, undefined]) {
      const $api = { get: vi.fn(() => (answer ? Promise.resolve({ data: answer }) : Promise.reject({ response: { status: 404 } }))) };
      const wrapper = mount(OperationResults, { props: { operation }, global: { provide: { $api } } });
      await flushPromises();
      for (const button of wrapper.findAll("button.details")) await button.trigger("click");
      labels.push(...wrapper.findAll("dt, button:not(.fold), fieldset label, .counts p, .sum span, .line strong, h3").map((part) => part.text()));
      wrapper.unmount();
    }
  }
  const small = new Set(["of", "on", "for"]);
  const wrong = labels.filter((label) => label.split(/[\s:,-]+/).some((word) => /^[a-z]/.test(word) && !small.has(word)));
  expect(new Set(labels).size).toBeGreaterThanOrEqual(38);
  expect(wrong).toEqual([]);
});
