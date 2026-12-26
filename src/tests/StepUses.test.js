import { flushPromises, mount } from "@vue/test-utils";
import { axe, toHaveNoViolations } from "jest-axe";
import { vi } from "vitest";

import OperationResults from "@/components/operations/results/OperationResults.vue";
import operationAnswer from "./fixtures/operationAnswer.json";
import stepsAnswer from "./fixtures/stepsAnswer.json";

expect.extend(toHaveNoViolations);

// An operation that uses one step `count` times between two others. While it runs, the last use has no command yet.
// Some of the uses fail, each on the last computer.
function makeAnswers(count, computers, isRunning) {
  const [run] = stepsAnswer.steps[0].runs;
  const hosts = Array.from({ length: computers }, (_, index) => ({ ...operationAnswer.host_group[0], paw: `paw${index}`, host: `lab-ws-0${index + 1}` }));
  const chain = [];
  const makeStep = (id, change = {}, isOpen = false) => {
    const runs = isOpen ? [] : hosts.map(({ paw, host }, index) => {
      const link_id = `${id}-${index}`;
      const command = `do ${id}`;
      const hasFailed = index === computers - 1 && id.endsWith("3");
      chain.push({ ...operationAnswer.chain[0], id: link_id, paw, host, command, plaintext_command: command, used: [], facts: [] });
      return { ...run, link_id, paw, host, result: { state: hasFailed ? "failed" : "worked" }, found: [], detection: null, detection_history: [] };
    });
    const not_run = isOpen ? hosts.map(({ paw, host }) => ({ paw, host, code: "not_yet", text: "No command yet", recorded: true })) : [];
    return { ...stepsAnswer.steps[0], step_id: id, group: null, values: {}, name: `Name of ${id}`, runs, not_run, ...change };
  };
  const uses = Array.from({ length: count }, (_, index) => makeStep(`use-${index}`, {
    group: "g", ability_id: "ab-use", name: "Do It Again", attack: { technique_id: "T1000", technique_name: "Again and Again" },
    values: { [hosts[0].platform]: [{ trait: "number", value: index }] },
  }, isRunning && index === count - 1));
  const steps = { ...structuredClone(stepsAnswer), steps: [makeStep("first"), ...uses, makeStep("last")], other_runs: [] };
  const operation = { ...structuredClone(operationAnswer), state: isRunning ? "running" : "finished", host_group: hosts, chain };
  return { operation, steps };
}

let wrapper;
let $api;
async function show({ operation, steps }) {
  $api = { get: vi.fn(async () => ({ data: structuredClone(steps) })), put: vi.fn() };
  wrapper = mount(OperationResults, { props: { operation }, global: { provide: { $api } }, attachTo: document.body });
  await flushPromises();
}
const words = (part) => part.text().replace(/\s+/g, " ");
const heading = () => wrapper.find(".step-heading");
const fold = () => wrapper.find(".step-heading button");
const list = () => document.getElementById(fold().attributes("aria-controls"));
const isOpen = () => [fold().attributes("aria-expanded"), list().style.display !== "none"];
const poll = async (change = {}) => {
  await wrapper.setProps({ operation: { ...JSON.parse(JSON.stringify(wrapper.props("operation"))), ...change } });
  await flushPromises();
};

afterEach(() => wrapper.unmount());

const LETTERS = [..."abcdefghijklmnopqrstuvwxyz", "-27", "-28"];
const cases = [2, 4, 28].flatMap((count) => [1, 2].flatMap((computers) => [true, false].map((isRunning) => [count, computers, isRunning])));

describe.each(cases)("%i uses of a step on %i computers, running: %s", (count, computers, isRunning) => {
  beforeEach(() => show(makeAnswers(count, computers, isRunning)));

  test("stand below one heading, each with its letter, command and boxes", () => {
    const commands = count - (isRunning ? 1 : 0);
    const failed = Math.floor((commands + 6) / 10);
    const sum = [`${commands * computers - failed} Worked`, failed && `${failed} Failed`, isRunning && `${computers} Not Started Yet`].filter(Boolean).join(", ");
    expect(wrapper.findAll(".step-heading").map(words)).toEqual([expect.stringMatching(new RegExp(`^Step 2Do It Again.*T1000 Again and Again.*${sum}$`))]);
    expect(isOpen()).toEqual(["true", true]);
    expect(wrapper.findAll(".step .place").map((place) => place.text())).toEqual(["Step 1", ...LETTERS.slice(0, count).map((letter) => `Step 2${letter}`), "Step 3"]);
    const uses = wrapper.findAll(".uses .step");
    expect(uses).toHaveLength(count);
    uses.forEach((use, index) => {
      const hasCommand = index < commands;
      expect(use.find(".what").text()).toBe(hasCommand ? `do use-${index}` : `number = ${index}`);
      expect(use.findAll("fieldset").map((boxes) => boxes.find("legend").text())).toEqual(
        hasCommand ? Array.from({ length: computers }, (_, other) => `Step 2${LETTERS[index]}, Do It Again on lab-ws-0${other + 1}`) : []
      );
      // Only for screen readers
      use.findAll("legend").forEach((legend) => legend.element.remove());
      expect(use.text()).not.toMatch(/Do It Again|T1000/);
    });
    expect(wrapper.find(".counts").text()).toMatch(/^3 of 3 Steps Started/);
  });
});

describe("the heading", () => {
  beforeEach(() => show(makeAnswers(4, 2, true)));

  test("folds and unfolds, and stays so when the page loads again", async () => {
    await fold().trigger("click");
    expect(isOpen()).toEqual(["false", false]);
    await poll();
    await poll({ state: "finished" });
    expect(isOpen()).toEqual(["false", false]);
    await fold().trigger("click");
    expect(isOpen()).toEqual(["true", true]);
    await fold().trigger("click");
    // Another operation starts with all uses on the screen
    await poll({ id: "other" });
    expect(isOpen()).toEqual(["true", true]);
  });

  test("a fold from before the steps were loaded stays too", async () => {
    wrapper.unmount();
    const { operation, steps } = makeAnswers(4, 2, false);
    operation.adversary.atomic_ordering = steps.steps.map(({ step_id, group, ability_id }) => ({ ability_id, metadata: { step_id, group } }));
    let answer;
    $api = { get: vi.fn(() => new Promise((resolve) => (answer = resolve))) };
    wrapper = mount(OperationResults, { props: { operation }, global: { provide: { $api } }, attachTo: document.body });
    await flushPromises();
    await fold().trigger("click");
    answer({ data: steps });
    await flushPromises();
    expect(wrapper.find(".uses .what").text()).toBe("do use-0");
    expect(isOpen()).toEqual(["false", false]);
  });

  test("is a button that the keyboard reaches, before its uses", () => {
    expect(fold().element.tagName).toBe("BUTTON");
    expect(fold().element.tabIndex).toBe(0);
    expect(heading().element.compareDocumentPosition(list())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  test("keeps a note that somebody is typing", async () => {
    await wrapper.find(".uses .details").trigger("click");
    await wrapper.find(".uses form input").setValue("My note");
    await fold().trigger("click");
    await fold().trigger("click");
    expect(wrapper.find(".uses form input").element.value).toBe("My note");
  });

  // While the abilities are not here, or are gone, only a use with a command knows how the step is called
  describe.each([0, 1, 2])("when only use %i knows its name", (known) => {
    const expected = /^Step 2Do It Again.*T1000 Again and Again/;

    test("takes name and technique from there", async () => {
      wrapper.unmount();
      const answers = makeAnswers(3, 1, false);
      answers.steps.steps.slice(1, -1).forEach((use, index) => index !== known && Object.assign(use, { name: null, attack: {} }));
      await show(answers);
      expect(words(heading())).toMatch(expected);
    });

    test("takes them from there on a server without the steps", async () => {
      wrapper.unmount();
      const { operation, steps } = makeAnswers(3, 1, false);
      const [first, ...others] = steps.steps;
      const ability = { ...operation.chain[0].ability, ability_id: "ab-use", name: "Do It Again", technique_id: "T1000", technique_name: "Again and Again" };
      operation.chain = operation.chain.filter(({ id }) => id === `use-${known}-0`).map((link) => ({ ...link, step_id: `use-${known}`, ability }));
      operation.adversary.atomic_ordering = [first, ...others].map(({ step_id, group, ability_id }) => ({ ability_id, metadata: { step_id, group } }));
      $api = { get: vi.fn(() => Promise.reject({ response: { status: 404 } })) };
      wrapper = mount(OperationResults, { props: { operation }, global: { provide: { $api } }, attachTo: document.body });
      await flushPromises();
      expect(words(heading())).toMatch(expected);
      expect(wrapper.findAll(".uses .step")).toHaveLength(3);
    });
  });

  test("has no accessibility violations", async () => {
    expect(await axe(wrapper.element, { rules: { region: { enabled: false } } })).toHaveNoViolations();
  });
});

test("steps that look alike get no heading unless the server puts them together", async () => {
  const answers = makeAnswers(4, 1, false);
  answers.steps.steps.forEach((step) => (step.group = null));
  await show(answers);
  expect(heading().exists()).toBe(false);
  expect(wrapper.findAll(".step .place").map((place) => place.text())).toEqual([1, 2, 3, 4, 5, 6].map((number) => `Step ${number}`));
  expect(wrapper.findAll(".step .name").filter((name) => name.text() === "Do It Again")).toHaveLength(4);
});
