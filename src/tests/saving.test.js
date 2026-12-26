import { flushPromises, mount } from "@vue/test-utils";
import { vi } from "vitest";

import OperationResults from "@/components/operations/results/OperationResults.vue";
import { useOperationStore } from "@/stores/operationStore";
import operationAnswer from "./fixtures/operationAnswer.json";
import stepsAnswer from "./fixtures/stepsAnswer.json";

// Two uses of one step, so that there is something to fold up as well
const steps = structuredClone(stepsAnswer);
steps.steps.push({ ...structuredClone(steps.steps[1]), step_id: "again" });
steps.steps[3].runs.forEach((run) => (run.link_id += "-again"));
steps.steps.push(steps.steps.splice(2, 1)[0]);
steps.steps.slice(1, 3).forEach((step) => (step.group = "g"));

const markOf = (linkId) => steps.steps.flatMap(({ runs }) => runs).find((run) => run.link_id === linkId).detection;

let wrapper;
let answers;
const refusal = new Error("Network <b>Error</b>");

async function open() {
  answers = [];
  const $api = {
    get: vi.fn(async (url) => ({ data: structuredClone(url.endsWith("/steps") ? steps : { detection: markOf(url.split("/links/")[1]) }) })),
    put: vi.fn((url, mark) => new Promise((resolve, reject) => answers.push({ accept: () => resolve({ data: { detection: mark } }), refuse: () => reject(refusal) }))),
  };
  wrapper = mount(OperationResults, { props: { operation: structuredClone(operationAnswer) }, global: { provide: { $api } }, attachTo: document.body });
  await flushPromises();
  for (const button of wrapper.findAll("button.details")) await button.trigger("click");
}
async function close() {
  answers.forEach(({ accept }) => accept());
  await flushPromises();
  if (wrapper.exists()) wrapper.unmount();
  document.querySelectorAll(".notification").forEach((toast) => toast.remove());
}
beforeEach(open);
afterEach(async () => {
  vi.useRealTimers();
  await close();
});

// Everything on the page that saves by itself: { part, change }
const savers = () => [
  ...wrapper.findAll("fieldset").map((part) => ({ part, change: () => part.find("input:not(:checked)").setValue(true) })),
  ...wrapper.findAll("form").map((part) => ({ part, change: async () => {
    await part.find("input").setValue(`A new note ${Math.random()}`);
    await part.trigger("submit");
  } })),
];
const outside = () => [...document.querySelectorAll(".notification")].map((toast) => toast.textContent);
const asksBeforeLeaving = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

test("there are boxes and notes, for steps with one use and with several", () => {
  expect(savers().length).toBeGreaterThanOrEqual(10);
  expect(savers().filter(({ part }) => part.element.closest(".uses")).length).toBeGreaterThanOrEqual(8);
});

test("the row says Saving only after a second, and not any more at the end", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const count = savers().length;
  for (let index = 0; index < count; index += 1) {
    const { part, change } = savers()[index];
    const line = () => part.find("[role=status]").text();
    await change();
    await vi.advanceTimersByTimeAsync(900);
    expect(line()).toBe("");
    await vi.advanceTimersByTimeAsync(200);
    expect([index, line()]).toEqual([index, "Saving"]);
    expect(wrapper.findAll("[role=status]").filter((other) => other.text() === "Saving")).toHaveLength(1);
    if (index % 2) answers[index].accept();
    else answers[index].refuse();
    await vi.advanceTimersByTimeAsync(0);
    await flushPromises();
    expect(line()).toBe("");
    expect(part.find("[role=alert]").text()).toBe(index % 2 ? "" : `Not Saved: ${refusal.message}`);
  }
  expect(outside()).toEqual([]);
});

// Type: somebody goes on while a change is on its way, and the change is lost without a word. The test finds by itself what
// can be folded up around each part that saves.
describe("a change on its way", () => {
  const waysToLeave = ({ element }) => [
    ...wrapper.findAll("[aria-expanded=true]").filter((button) => document.getElementById(button.attributes("aria-controls")).contains(element))
      .map((button) => () => button.trigger("click")),
    () => wrapper.setProps({ operation: { ...structuredClone(operationAnswer), id: "other", chain: [] } }),
    () => wrapper.unmount(),
  ];

  test("is refused with words wherever one has gone", async () => {
    let count = 0;
    for (let index = 0; index < savers().length; index += 1) {
      for (let way = 0; way < waysToLeave(savers()[index].part).length; way += 1) {
        const { part, change } = savers()[index];
        await change();
        await flushPromises();
        await waysToLeave(part)[way]();
        answers[0].refuse();
        await flushPromises();
        expect(outside()).toEqual([expect.stringMatching(/^Step \d+[ab]?, .+ on .+\. Not Saved: Network <b>Error<\/b>$/)]);
        count += 1;
        await close();
        await open();
      }
    }
    expect(count).toBeGreaterThanOrEqual(33);
  });

  test("makes the browser ask before the page is closed, also from another view", async () => {
    expect(asksBeforeLeaving()).toBe(false);
    const [first, second] = savers();
    await first.change();
    await second.change();
    await flushPromises();
    expect(asksBeforeLeaving()).toBe(true);
    answers[0].refuse();
    await flushPromises();
    expect(asksBeforeLeaving()).toBe(true);
    wrapper.unmount();
    expect(asksBeforeLeaving()).toBe(true);
    answers[1].accept();
    await flushPromises();
    expect(asksBeforeLeaving()).toBe(false);
  });

  test("is there for who comes back later", async () => {
    await savers()[0].change();
    await flushPromises();
    wrapper.unmount();
    const { getOperation } = useOperationStore();
    getOperation.mockClear();
    answers[0].accept();
    await flushPromises();
    // The new view loads the steps again when the operation in the store is replaced
    expect(getOperation).toHaveBeenCalledWith(expect.anything(), operationAnswer.id);
    expect(outside()).toEqual([]);
  });
});
