import { flushPromises, mount } from "@vue/test-utils";
import { axe, toHaveNoViolations } from "jest-axe";
import { vi } from "vitest";

import operationAnswer from "./fixtures/operationAnswer.json";
import recordedAnswer from "./fixtures/operationAnswerRecorded.json";
import stepsAnswer from "./fixtures/stepsAnswer.json";
import { useCoreStore } from "@/stores/coreStore";
import OperationResults from "@/components/operations/results/OperationResults.vue";
import { useOperationStore } from "@/stores/operationStore";

expect.extend(toHaveNoViolations);

const notFound = { response: { status: 404 } };
let wrapper;
let $api;

// What the server holds now. The page may still show something older.
let server;
// Like core: the answer is the link with its new mark, and the old mark becomes an earlier one
const runsOnServer = () => (server.steps ? [...server.steps.steps.flatMap(({ runs }) => runs), ...(server.steps.other_runs ?? [])] : server.operation.chain);
const onServer = (linkId) => runsOnServer().find((run) => (run.link_id ?? run.id) === linkId);
function setMark(linkId, mark, by = {}) {
  const run = onServer(linkId);
  if (run.detection) run.detection_history = [run.detection, ...(run.detection_history ?? [])];
  run.detection = { ...mark, set_by: "red", set_by_type: "user", set_at: `2026-12-23T10:00:${10 + (server.clock += 1)}Z`, ...by };
}
const linkAnswer = (id) => ({ data: structuredClone({ id, detection: onServer(id).detection }) });
async function saveMark(url, mark) {
  const id = url.split("/").at(-2);
  setMark(id, mark);
  return linkAnswer(id);
}
async function getAnswer(url) {
  if (!url.endsWith("/steps")) return linkAnswer(url.split("/links/")[1]);
  if (!server.steps) throw notFound;
  return { data: structuredClone(server.steps) };
}

async function show({ operation = operationAnswer, steps } = {}) {
  server = structuredClone({ operation, steps, clock: 0 });
  $api = { get: vi.fn(getAnswer), put: vi.fn(saveMark) };
  wrapper = mount(OperationResults, {
    props: { operation: structuredClone(operation) },
    global: { provide: { $api } },
    attachTo: document.body,
  });
  await flushPromises();
}

function waitingOperation() {
  const operation = structuredClone(operationAnswer);
  operation.state = "running";
  operation.chain.splice(3);
  [1, 2].forEach((index) => Object.assign(operation.chain[index], { status: -1, collect: "", finish: null }));
  return operation;
}

const boxes = () => wrapper.findAll("input[type=checkbox]");
const marks = () => wrapper.findAll("fieldset");
const box = (index, state) => marks()[index].find(`input[value=${state}]`);
// "D" and "N" for a tick at Detected and at Not Detected, "-" for none, for each command
const ticks = () => marks().map((pair) => ["D", "N"].filter((_, index) => pair.findAll("input")[index].element.checked).join("") || "-").join(" ");
// A change of the operation, for example a new step. The page waits a few seconds before it asks for the results again.
async function follow(operation) {
  await wrapper.setProps({ operation });
  await vi.advanceTimersByTimeAsync(5000);
  await flushPromises();
}
const poll = () => follow(JSON.parse(JSON.stringify(wrapper.props("operation"))));
async function openAll() {
  for (const button of wrapper.findAll("button.details")) await button.trigger("click");
}
const said = () => wrapper.find("[role=status]").text();
// The words behind Details: { Time: "9:01:00 AM", … } for each command
const details = () => wrapper.findAll("dl").map((entry) => Object.fromEntries(entry.findAll("dt").map((term) => [term.text(), term.element.nextElementSibling.textContent.replace(/\s+/g, " ").trim()])));
const buttonNamed = (name) => wrapper.findAll("button").find((button) => (button.attributes("aria-label") ?? button.text()).startsWith(name));

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
});
afterEach(() => {
  wrapper.unmount();
  vi.useRealTimers();
});

describe("a server without the new fields", () => {
  beforeEach(() => show());

  test("shows the ladder and says what is not recorded", () => {
    const text = wrapper.text();
    // One count: no second one of the commands, none of what did not start
    expect(wrapper.find(".counts").text()).toBe("2 of 3 Steps Started: 2 Worked, 1 Timed Out");
    expect(text).toContain("Not Run on lab-ws-01: Reason not recorded");
    expect(text).toMatch(/Not Recorded: .*detection/);
    expect(text).not.toMatch(/not yet|did not|\d+ commands|unknown|defenders/i);
    expect(boxes()).toHaveLength(0);
  });

  test("asks for the steps only once", async () => {
    await wrapper.setProps({ operation: structuredClone(operationAnswer) });
    await flushPromises();
    expect($api.get).toHaveBeenCalledTimes(1);
  });

  test("has no accessibility violations", async () => {
    expect(await axe(wrapper.element)).toHaveNoViolations();
    await openAll();
    expect(await axe(wrapper.element)).toHaveNoViolations();
  });
});

describe("a server that records steps and marks", () => {
  beforeEach(() => show({ steps: stepsAnswer }));

  test("shows two boxes for each command, and nothing that asks", async () => {
    expect(ticks()).toBe("D N -");
    marks().forEach((pair) => expect(pair.findAll("label").map((label) => label.text())).toEqual(["Detected", "Not Detected"]));
    expect(marks().map((pair) => [pair.find("legend").text(), pair.find("legend").classes()])).toEqual([
      ["Step 1, Find computer names on lab-ws-01", ["is-sr-only"]],
      ["Step 2, Write a marker file on lab-ws-01", ["is-sr-only"]],
      ["Step 2, Write a marker file on lab-ws-01", ["is-sr-only"]],
    ]);
    expect(wrapper.find(".counts").findAll("p").map((p) => p.text())).toEqual(["2 of 3 Steps Started: 2 Worked, 1 Timed Out", "1 Detected, 1 Not Detected"]);
    const text = wrapper.text();
    expect(text).toContain("Not Run on lab-ws-01: No value for host.file.path");
    expect(text).not.toMatch(/%|score|unknown|defenders|\?/i);
  });

  test("the details hold the rest", async () => {
    expect(wrapper.findAll("dl")).toHaveLength(0);
    expect(wrapper.text()).not.toContain("ALERT-4711");
    await openAll();
    const [first, second, third] = details();
    expect(first).toMatchObject({ Command: "cat /etc/hosts", Evidence: "ALERT-4711", Marked: expect.stringMatching(/^Detected · dana · /), Time: expect.stringMatching(/^\d+:\d\d:\d\d.[AP]M · \d+ s/) });
    expect(wrapper.find("dd span").attributes("title")).toMatch(/2026.+ to .+2026/);
    expect(wrapper.findAll("form input").map((input) => input.element.value)).toEqual(["Alert after 2 minutes", "File log shows it, no alert", ""]);
    expect(second).toMatchObject({ Used: "remote.host.name = alpha · Step 1", "Clean-Up": "Done, Not Checked" });
    expect(third).not.toHaveProperty("Marked");
    expect(third["Clean-Up"]).toBe("Failed");
    expect(Object.keys(first)).not.toContain("Clean-Up");
  });

  test("the earlier marks say who, when and why", async () => {
    setMark("l-101", { state: "not_detected", note: "Wrong rule", evidence: [] });
    setMark("l-101", { state: "unknown", note: "", evidence: [] }, { set_by_type: "api_key" });
    setMark("l-101", { state: "detected", note: "", evidence: [] });
    await poll();
    await openAll();
    const earlier = wrapper.findAll("dt").find((term) => term.text() === "Earlier Marks").element.nextElementSibling.children;
    const time = String.raw`(\d+\/\d+, )?\d+:\d\d:\d\d.[AP]M.*2026.*`;
    expect([...earlier].map((line) => line.textContent.replace(/\s+/g, " ").trim())).toEqual([
      expect.stringMatching(new RegExp(`^Unknown · red \\(API key\\) · ${time}[^·]$`)),
      expect.stringMatching(new RegExp(`^Not Detected · red · ${time} · Wrong rule$`)),
      expect.stringMatching(new RegExp(`^Detected · dana · ${time} · Alert after 2 minutes · ALERT-4711$`)),
    ]);
  });

  test("a tick is saved at once, with the note and the evidence that are there", async () => {
    // This answer still has the old mark: it is on its way before
    let answer;
    $api.get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await poll();
    $api.get.mockReset().mockImplementation(async (url) => (url.endsWith("/steps") ? new Promise(() => {}) : getAnswer(url)));
    await box(0, "not_detected").setValue(true);
    expect(ticks()).toBe("N N -");
    await flushPromises();
    expect($api.put).toHaveBeenCalledWith(`/api/v2/operations/${operationAnswer.id}/links/l-101/detection`, {
      state: "not_detected", note: "Alert after 2 minutes", evidence: ["ALERT-4711"],
    });
    expect(said()).toBe("Saved: Not Detected, Find computer names on lab-ws-01");
    answer({ data: stepsAnswer });
    await flushPromises();
    expect(ticks()).toBe("N N -");
    expect(wrapper.find(".counts").text()).toContain("2 Not Detected");
  });

  test("no tick is unknown for the server", async () => {
    await box(0, "detected").setValue(false);
    await flushPromises();
    expect($api.put.mock.calls[0][1].state).toBe("unknown");
    expect(ticks()).toBe("- N -");
  });

  test("a tick on its way does not jump back when the page loads again", async () => {
    let answer;
    $api.put.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await box(2, "detected").setValue(true);
    await poll();
    await poll();
    expect(ticks()).toBe("D N D");
    answer(await saveMark("links/l-103/detection", { state: "detected", note: "", evidence: [] }));
    await flushPromises();
    await poll();
    expect(ticks()).toBe("D N D");
  });

  test("an answer that was asked for earlier and comes later is not shown", async () => {
    const answers = [];
    $api.get.mockImplementation((url) => (url.endsWith("/steps") ? new Promise((resolve) => answers.push(resolve)) : getAnswer(url)));
    await poll();
    // After a tick the page asks at once
    await box(2, "detected").setValue(true);
    await flushPromises();
    expect(answers).toHaveLength(2);
    const changed = structuredClone(server.steps);
    changed.steps[0].runs[0].detection.state = "not_detected";
    answers[1]({ data: changed });
    await flushPromises();
    answers[0]({ data: stepsAnswer });
    await flushPromises();
    expect(ticks()).toBe("N N D");
  });

  test("the mark that somebody else set later wins", async () => {
    await box(2, "detected").setValue(true);
    await flushPromises();
    const later = structuredClone(stepsAnswer);
    // In the same second
    later.steps[1].runs[1].detection = { state: "not_detected", note: "", evidence: [], set_by: "dana", set_at: onServer("l-103").detection.set_at };
    server.steps = later;
    await poll();
    expect(ticks()).toBe("D N N");
  });

  test("quick ticks reach the server one after the other, and the last one stays", async () => {
    const waiting = [];
    $api.put.mockImplementation((url, mark) => new Promise((resolve) => waiting.push(() => resolve(saveMark(url, mark)))));
    await box(2, "detected").setValue(true);
    await box(2, "not_detected").setValue(true);
    expect(ticks()).toBe("D N N");
    await flushPromises();
    expect(waiting).toHaveLength(1);
    waiting[0]();
    await flushPromises();
    expect(ticks()).toBe("D N N");
    waiting[1]();
    await flushPromises();
    expect($api.put.mock.calls.map(([, { state }]) => state)).toEqual(["detected", "not_detected"]);
    expect(ticks()).toBe("D N N");
  });

  const refused = Object.assign(new Error("Request failed"), { response: { status: 403, data: { error: "Not <b>yours</b>" } } });
  test.each([[refused, "Not Saved: Not <b>yours</b>"], [new Error("Network Error"), "Not Saved: Network Error"]])("a refused tick goes back and says so: %#", async (refusal, words) => {
    $api.put.mockRejectedValueOnce(refusal);
    await box(0, "not_detected").setValue(true);
    await flushPromises();
    expect(ticks()).toBe("D N -");
    expect(marks()[0].find("[role=alert]").text()).toBe(words);
    expect(said()).toBe("");
    // The next one works, and the message goes
    await box(0, "not_detected").setValue(true);
    await flushPromises();
    expect(ticks()).toBe("N N -");
    expect(marks()[0].find("[role=alert]").text()).toBe("");
  });

  test("a note is saved with its own button and keeps the mark", async () => {
    await openAll();
    const form = wrapper.find("form");
    await form.trigger("submit");
    expect($api.put).not.toHaveBeenCalled();
    await form.find("input").setValue("Only in the log");
    expect($api.put).not.toHaveBeenCalled();
    // Tick first: the note must not bring the old mark back, nor the tick take the new note away
    await box(0, "not_detected").setValue(true);
    await form.trigger("submit");
    await box(0, "detected").setValue(true);
    await flushPromises();
    expect($api.put.mock.calls.map(([, { state, note, evidence }]) => [state, note, evidence])).toEqual([
      ["not_detected", "Alert after 2 minutes", ["ALERT-4711"]],
      ["not_detected", "Only in the log", ["ALERT-4711"]],
      ["detected", "Only in the log", ["ALERT-4711"]],
    ]);
    expect(form.find("input").element.value).toBe("Only in the log");
  });

  test("a refused note shows a message and keeps the text", async () => {
    await openAll();
    $api.put.mockRejectedValue(refused);
    const form = wrapper.find("form");
    await form.find("input").setValue("My note");
    await form.trigger("submit");
    await flushPromises();
    expect(form.find("[role=alert]").text()).toBe("Not Saved: Not <b>yours</b>");
    expect(form.find("input").element.value).toBe("My note");
  });

  test("a new answer changes the notes but not what somebody is typing, also when the details are closed", async () => {
    await openAll();
    const notes = () => wrapper.findAll("form input").map((input) => input.element.value);
    await wrapper.find("form input").setValue("Still typing");
    await wrapper.find("button.details").trigger("click");
    const changed = structuredClone(stepsAnswer);
    changed.steps[0].runs[0].detection.note = "By somebody else";
    changed.steps[1].runs[0].detection.note = "Changed";
    server.steps = changed;
    await poll();
    expect(notes()).toEqual(["Still typing", "Changed", ""]);
  });

  test("another operation never shows the steps of the first one", async () => {
    $api.get.mockRejectedValue({ response: { status: 500 } });
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    await wrapper.setProps({ operation: { ...structuredClone(operationAnswer), id: "other", chain: [] } });
    await flushPromises();
    expect(wrapper.text()).toContain("0 of 3 Steps Started");
    // Not loaded is not the same as not recorded
    expect(wrapper.text()).toContain("Not Loaded: commands and values");
    expect(wrapper.text()).not.toMatch(/not recorded/i);
  });

  test("text from targets stays text", async () => {
    const code = '<img src=x onerror="alert(1)">';
    const spoiled = JSON.parse(JSON.stringify(stepsAnswer), (key, value) =>
      ["name", "value", "host", "note", "text", "set_by"].includes(key) ? code : value
    );
    server.steps = spoiled;
    const operation = structuredClone(operationAnswer);
    operation.chain.forEach((link) => (link.command = link.plaintext_command = code));
    await wrapper.setProps({ operation });
    await flushPromises();
    await openAll();
    expect(wrapper.findAll("code, pre").map((shown) => shown.text())).toEqual(Array(5).fill(code));
    expect(wrapper.find("img").exists()).toBe(false);
  });

  test("has no accessibility violations", async () => {
    expect(await axe(wrapper.element)).toHaveNoViolations();
    await openAll();
    expect(await axe(wrapper.element)).toHaveNoViolations();
  });
});

// The page of a finished operation is not loaded again, so what it shows can be hours old
describe.each([
  ["with the steps call", { steps: stepsAnswer }],
  ["without the steps call", { operation: recordedAnswer }],
])("somebody else has marked a command since the page was loaded, %s", (_, answers) => {
  const linkIds = answers.steps ? ["l-101", "l-102", "l-103"] : recordedAnswer.chain.filter((link) => !link.cleanup && link.collect).map(({ id }) => id);
  const dana = { set_by: "dana", set_at: "2026-12-23T09:00:00Z" };
  const lastMark = (index) => {
    const { state, note, evidence, set_by } = onServer(linkIds[index]).detection;
    return { state, note, evidence, set_by };
  };
  const noteForm = (index) => wrapper.findAll("form")[index];
  async function writeNote(index, text) {
    await noteForm(index).find("input").setValue(text);
    await noteForm(index).trigger("submit");
    await flushPromises();
  }

  beforeEach(async () => {
    await show(answers);
    await openAll();
  });

  test("a tick keeps the note and the evidence that the page does not show yet", async () => {
    expect(ticks().at(-1)).toBe("-");
    setMark(linkIds[2], { state: "detected", note: "IDS alert 42", evidence: ["A-1"] }, dana);
    await box(2, "not_detected").setValue(true);
    await flushPromises();
    expect(lastMark(2)).toEqual({ state: "not_detected", note: "IDS alert 42", evidence: ["A-1"], set_by: "red" });
    expect(noteForm(2).find("input").element.value).toBe("IDS alert 42");
  });

  test("a note keeps the tick and the evidence that the page does not show yet", async () => {
    setMark(linkIds[2], { state: "detected", note: "", evidence: ["SIEM-7"] }, dana);
    await writeNote(2, "checked the log");
    expect(lastMark(2)).toEqual({ state: "detected", note: "checked the log", evidence: ["SIEM-7"], set_by: "red" });
    expect(ticks().at(-1)).toBe("D");
  });

  test("a note does not take the place of one that nobody could read here", async () => {
    setMark(linkIds[2], { state: "unknown", note: "IDS alert <b>42</b>", evidence: [] }, dana);
    await writeNote(2, "checked the log");
    expect(lastMark(2)).toMatchObject({ note: "IDS alert <b>42</b>", set_by: "dana" });
    expect(noteForm(2).find("[role=alert]").text()).toBe('Not Saved: dana wrote "IDS alert <b>42</b>"');
    expect(noteForm(2).find("input").element.value).toBe("checked the log");
    // Now it is known
    await noteForm(2).trigger("submit");
    await flushPromises();
    expect(lastMark(2)).toMatchObject({ note: "checked the log", set_by: "red" });
    expect(noteForm(2).find("[role=alert]").text()).toBe("");
  });

  test("taking a tick away does not take the tick of somebody else away", async () => {
    await box(2, "detected").setValue(true);
    await flushPromises();
    setMark(linkIds[2], { state: "not_detected", note: "", evidence: [] }, { set_by: "dana" });
    await box(2, "detected").setValue(false);
    await flushPromises();
    expect(lastMark(2)).toMatchObject({ state: "not_detected", set_by: "dana" });
    expect(ticks().at(-1)).toBe("N");
    expect(marks()[2].find("[role=alert]").text()).toBe("Not Saved: dana marked it Not Detected");
  });

  test("nothing is saved if the mark of now cannot be read", async () => {
    $api.get.mockRejectedValue(new Error("Network Error"));
    await box(2, "detected").setValue(true);
    await flushPromises();
    expect($api.put).not.toHaveBeenCalled();
    expect(ticks().at(-1)).toBe("-");
    expect(marks()[2].find("[role=alert]").text()).toBe("Not Saved: Network Error");
  });

  // Everything on the page that changes a mark, on top of every mark that somebody else can have set
  test("each box and each note changes one thing at most, or says that it changed nothing", async () => {
    const changers = () => wrapper.findAll("input[type=checkbox], form");
    const count = changers().length;
    expect(count).toBeGreaterThanOrEqual(9);
    for (let index = 0; index < count; index += 1) {
      for (const state of ["detected", "not_detected", "unknown"]) {
        wrapper.unmount();
        await show(answers);
        await openAll();
        linkIds.forEach((id) => setMark(id, { state, note: `Of dana for ${id}`, evidence: [`E-${id}`] }, dana));
        const before = linkIds.map((_, place) => lastMark(place));
        const changer = changers()[index];
        if (changer.element.tagName === "FORM") {
          await changer.find("input").setValue("Something new");
          await changer.trigger("submit");
        } else await changer.setValue(!changer.element.checked);
        await flushPromises();
        const changed = linkIds.flatMap((_, place) => ["state", "note", "evidence"].filter((part) => String(lastMark(place)[part]) !== String(before[place][part])));
        const problems = wrapper.findAll("[role=alert]").map((alert) => alert.text()).filter(Boolean);
        expect(changed.length + problems.length).toBeLessThanOrEqual(1);
        // A note is never replaced unread
        expect(changed).not.toContain("note");
        expect(changed.length || problems.length || $api.put.mock.calls.length).toBeTruthy();
      }
    }
  });
});

describe("a note that somebody else changes while one is typing", () => {
  test("is not replaced unread, also when the page has loaded it", async () => {
    await show({ steps: stepsAnswer });
    await openAll();
    const form = wrapper.find("form");
    await form.find("input").setValue("Still typing");
    setMark("l-101", { state: "detected", note: "By dana", evidence: [] }, { set_by: "dana" });
    await poll();
    await form.trigger("submit");
    await flushPromises();
    expect($api.put).not.toHaveBeenCalled();
    expect(form.find("[role=alert]").text()).toBe('Not Saved: dana wrote "By dana"');
  });
});

// Only the steps tell which values are secret. The operation has them in the clear.
describe("a secret value", () => {
  const secret = "hunter2";
  function answersWith() {
    const [operation, steps] = structuredClone([waitingOperation(), stepsAnswer]);
    operation.chain.forEach((link) => {
      const text = `login --pw ${secret}`;
      Object.assign(link, { command: text, plaintext_command: text, used: [{ trait: "my.pw", value: secret }], facts: [{ trait: "my.pw", value: secret }] });
    });
    steps.steps.flatMap(({ runs }) => runs).forEach((run) => (run.values = [{ name: "my.pw", secret: true, from: "start" }]));
    return { operation, steps };
  }
  const isShown = () => wrapper.html().includes(secret);
  const commands = () => wrapper.findAll(".waiting pre").map((command) => command.text());

  test("stays away until the server has said which values are secret", async () => {
    const answers = answersWith();
    await show(answers);
    wrapper.unmount();
    let answer;
    $api.get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    wrapper = mount(OperationResults, { props: { operation: answers.operation }, global: { provide: { $api } }, attachTo: document.body });
    await flushPromises();
    await openAll();
    expect(isShown()).toBe(false);
    expect(wrapper.text()).not.toMatch(/not recorded/i);
    expect(wrapper.findAll(".waiting").map((line) => line.find("p").text())).toEqual(["Command Not Loaded", "Command Not Loaded"]);
    expect(buttonNamed("Export CSV").attributes("disabled")).toBeDefined();
    answer({ data: answers.steps });
    await flushPromises();
    expect(isShown()).toBe(false);
    expect(commands()).toEqual(["login --pw (secret)", "login --pw (secret)"]);
    expect(buttonNamed("Export CSV").attributes("disabled")).toBeUndefined();
  });

  test("stays away when that call fails, and the page says so", async () => {
    const answers = answersWith();
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    server = structuredClone(answers);
    $api = { get: vi.fn(getAnswer).mockRejectedValueOnce({ response: { status: 500 } }), put: vi.fn() };
    wrapper = mount(OperationResults, { props: { operation: answers.operation }, global: { provide: { $api } }, attachTo: document.body });
    await flushPromises();
    await openAll();
    expect(isShown()).toBe(false);
    expect(wrapper.text()).toContain("Not Loaded: commands and values");
    expect(await axe(wrapper.element)).toHaveNoViolations();
    await buttonNamed("Try Again").trigger("click");
    await flushPromises();
    expect(wrapper.text()).not.toContain("Not Loaded");
    expect(commands()).toEqual(["login --pw (secret)", "login --pw (secret)"]);
  });

  test("stays away in a waiting command that is newer than the steps, and in its clean-up", async () => {
    const answers = answersWith();
    const newer = structuredClone(answers.operation);
    const used = [{ trait: "new.pw", value: "swordfish" }];
    newer.chain.push(
      { ...newer.chain[2], id: "l-new", command: "login --pw swordfish", plaintext_command: "login --pw swordfish", used },
      { ...newer.chain[2], id: "l-clean", cleanup: 1, command: "logout --pw swordfish", plaintext_command: "logout --pw swordfish", used }
    );
    await show(answers);
    $api.get.mockReturnValue(new Promise(() => {}));
    await wrapper.setProps({ operation: newer });
    await flushPromises();
    expect(wrapper.findAll(".waiting")).toHaveLength(4);
    expect(wrapper.html()).not.toContain("swordfish");
  });
});

describe("a server that records results on each link, without the steps call", () => {
  beforeEach(() => show({ operation: recordedAnswer }));

  test("says who decided, why a command failed and which clean-up is its own", async () => {
    const lines = wrapper.findAll(".result").map((line) => line.text());
    expect(lines).toEqual([
      expect.stringMatching(/Worked on lab-ws-01/), expect.stringMatching(/Worked on lab-ws-01/),
      expect.stringMatching(/Timed Out on lab-ws-01\s*Clean-Up Failed$/), expect.stringMatching(/Skipped on lab-ws-01: By red$/),
    ]);
    await openAll();
    const shown = details();
    expect(shown.map(({ Approved, Skipped }) => [Approved, Skipped].filter(Boolean).join().split(" · ")[0])).toEqual(["red", "red (API key)", "red", "red"]);
    expect(shown.map((entry) => entry["Clean-Up"])).toEqual([undefined, "Done, Not Checked", "Failed", undefined]);
  });

  test("lists only what this server does not record", () => {
    const text = wrapper.text();
    expect(text).toContain("Not Recorded: reasons for no command");
    expect(marks()).toHaveLength(3);
  });

  test("has no accessibility violations", async () => {
    expect(await axe(wrapper.element)).toHaveNoViolations();
    await openAll();
    expect(await axe(wrapper.element)).toHaveNoViolations();
  });
});

// Whatever a person does with a command, the message names it as the page does. The test finds the buttons itself.
describe("the message for screen readers", () => {
  const withoutNames = structuredClone(stepsAnswer);
  withoutNames.steps.forEach((step) => (step.name = null));
  const withOtherRun = structuredClone(stepsAnswer);
  withOtherRun.other_runs = [{ ...stepsAnswer.steps[0].runs[0], link_id: "l-900", name: "Typed in by hand", ability_id: "ab-hand" }];

  // Everything that sends something: the buttons of the waiting commands, the boxes and the notes
  const parts = () => wrapper.findAll(".buttons button, input[type=checkbox], form");
  function shownName(part) {
    const place = part.element.closest(".step") ?? part.element.closest("li");
    return place.querySelector("h4, strong").textContent.replace(/^(\w+\. )?(Clean-Up of )?/, "").trim();
  }

  test.each([
    ["steps from the server", { steps: stepsAnswer }, 9],
    ["abilities that the server does not know any more", { steps: withoutNames }, 9],
    ["a command that belongs to no step", { steps: withOtherRun }, 12],
    ["marks without steps", { operation: recordedAnswer }, 9],
    ["commands that wait", { operation: waitingOperation() }, 4],
  ])("names the command as the page does: %s", async (_, answers, count) => {
    for (let index = 0; index < count; index += 1) {
      if (index) {
        wrapper.unmount();
      }
      await show(answers);
      await openAll();
      expect(parts()).toHaveLength(count);
      useOperationStore().updateLink.mockResolvedValue({});
      const part = parts()[index];
      const name = shownName(part);
      if (part.element.tagName === "FORM") {
        await part.find("input").setValue("Seen in the log");
        await part.trigger("submit");
      } else if (part.element.tagName === "INPUT") await part.setValue(!part.element.checked);
      else await part.trigger("click");
      await flushPromises();
      expect(said()).toMatch(/^(Saved: (Detected|Not Detected|Unknown|Note),|Approved:|Skipped:) .+ on lab-ws-01$/);
      expect(said()).toContain(` ${name} on `);
    }
  });
});

describe("the lines of the steps", () => {
  beforeEach(() => show({ steps: stepsAnswer }));

  test("a new answer closes no details, another operation starts with closed ones", async () => {
    const button = () => wrapper.find("button.details");
    const panel = () => document.getElementById(button().attributes("aria-controls"));
    const isOpen = () => [button().attributes("aria-expanded"), panel().style.display !== "none"];
    expect(isOpen()).toEqual(["false", false]);
    await button().trigger("click");
    expect(isOpen()).toEqual(["true", true]);
    await poll();
    expect(isOpen()).toEqual(["true", true]);
    await wrapper.setProps({ operation: { ...structuredClone(operationAnswer), id: "other" } });
    await flushPromises();
    expect(isOpen()).toEqual(["false", false]);
  });

  test("the keyboard comes to the details after the only line, and before the lines of several", () => {
    const [single, several] = wrapper.findAll(".step").map((step) => step.findAll("button, input").map((part) => part.element.type));
    expect(single).toEqual(["checkbox", "checkbox", "button"]);
    expect(several).toEqual(["button", "checkbox", "checkbox", "checkbox", "checkbox"]);
  });

  test("a step without a command has no details", () => {
    expect(wrapper.findAll(".step").map((step) => step.findAll("button.details").length)).toEqual([1, 1, 0]);
  });

  test("the technique and the command stand below the name", () => {
    const how = wrapper.findAll(".step").map((step) => step.findAll(".what, .own").map((line) => line.text().replace(/\s+/g, " ")));
    expect(how[0]).toEqual([expect.stringMatching(/^T1018 .+ - cat \/etc\/hosts$/)]);
    // Two commands that differ
    expect(how[1].slice(1)).toEqual(["touch /tmp/alpha", "touch /tmp/bravo"]);
  });

  test("a very long command and a long value stay short on the line", async () => {
    const operation = structuredClone(operationAnswer);
    operation.chain[0].command = operation.chain[0].plaintext_command = "x".repeat(100000);
    const steps = structuredClone(stepsAnswer);
    steps.steps[0].runs[0].found = [1, 2, 3, 4, 5].map((digit) => ({ name: "a", value: `${digit}`.repeat(1000) }));
    server.steps = steps;
    await follow(operation);
    expect(wrapper.find(".step").text().length).toBeLessThan(1500);
    expect(wrapper.find(".found").text()).toMatch(/… and 2 more$/);
    await openAll();
    expect(wrapper.find("pre").text()).toHaveLength(100000);
  });

  test("says on how many computers", async () => {
    const steps = structuredClone(stepsAnswer);
    Object.assign(steps.steps[1].runs[1], { paw: "other", host: "lab-ws-02" });
    server.steps = steps;
    await poll();
    expect(wrapper.find(".counts").text()).toMatch(/^2 of 3 Steps Started on 2 Computers: 2 Worked, 1 Timed Out/);
    expect(wrapper.findAll(".step")[1].findAll(".line").map((line) => line.find(".result").text())).toEqual([
      expect.stringContaining("Worked on lab-ws-01"), expect.stringContaining("Timed Out on lab-ws-02"),
    ]);
  });

  test("lead to the full report only while the plugin for it is on", async () => {
    const store = useCoreStore();
    const link = () => wrapper.find("router-link-stub");
    for (const [plugins, isThere] of [[[{ name: "debrief", enabled: true }], true], [[{ name: "debrief", enabled: false }], false], [[], false]]) {
      store.availablePlugins = plugins;
      await flushPromises();
      expect(link().exists()).toBe(isThere);
      if (isThere) expect(link().attributes("to")).toBe("/plugins/debrief");
    }
  });
});

describe("waiting commands", () => {
  beforeEach(() => show({ operation: waitingOperation() }));

  test("approves and skips with the call of today, without sending the command again", async () => {
    const store = useOperationStore();
    store.updateLink.mockResolvedValue({ id: "l-102" });
    await buttonNamed("Approve Write a marker file").trigger("click");
    await flushPromises();
    expect(store.updateLink).toHaveBeenLastCalledWith($api, -3, null, { id: "l-102" });
    expect(wrapper.find("[role=status]").text()).toBe("Approved: Write a marker file on lab-ws-01");
    await buttonNamed("Skip Write a marker file").trigger("click");
    await flushPromises();
    expect(store.updateLink).toHaveBeenLastCalledWith($api, -2, null, { id: "l-102" });
  });

  test("take no room when the operation asks for nothing", async () => {
    const operation = waitingOperation();
    operation.chain.splice(1);
    await wrapper.setProps({ operation });
    expect(wrapper.text()).not.toContain("Waiting for You");
    await wrapper.setProps({ operation: { ...operation, autonomous: 0 } });
    expect(wrapper.text()).toContain("Waiting for You: 0");
  });

  test.each([["Approve", "approved"], ["Skip", "skipped"]])("%s says so when the server refuses", async (name, done) => {
    useOperationStore().updateLink.mockRejectedValue({ response: { status: 409, data: { error: "The command is over already" } } });
    await buttonNamed(name).trigger("click");
    await flushPromises();
    expect(wrapper.find("[role=alert]").text()).toBe(`The command was not ${done}. The command is over already`);
    expect(wrapper.find("[role=status]").text()).toBe("");
  });

  test("the keyboard goes on with the next command", async () => {
    useOperationStore().updateLink.mockImplementation(async () => {
      const operation = waitingOperation();
      operation.chain[1].status = -3;
      await wrapper.setProps({ operation });
      return {};
    });
    await buttonNamed("Approve").trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("Waiting for You: 1");
    expect(document.activeElement).toBe(buttonNamed("Approve").element);
  });

  test("after the last one the keyboard stays in the box", async () => {
    useOperationStore().updateLink.mockImplementation(async () => {
      const operation = waitingOperation();
      Object.assign(operation, { autonomous: 0 }).chain.splice(1);
      await wrapper.setProps({ operation });
      return {};
    });
    await buttonNamed("Skip").trigger("click");
    await flushPromises();
    expect(document.activeElement.textContent).toBe("Waiting for You: 0");
  });

  test("has no accessibility violations", async () => {
    expect(await axe(wrapper.element)).toHaveNoViolations();
    await openAll();
    expect(await axe(wrapper.element)).toHaveNoViolations();
  });
});
