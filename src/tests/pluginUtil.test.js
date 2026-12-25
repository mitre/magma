import { STATUS_CODES } from "node:http";
import { PLUGIN_STATES, explainAnswer, explainError, explainPluginState, getPluginActions, needsSomeoneAtServer } from "../utils/pluginUtil";

const yesNo = [true, false];
const live = ["on", "off", "reload"].reduce((sets, item) => [...sets, ...sets.map((set) => [...set, item])], [[]]);

// Every plugin that the fields of the API can describe
const plugins = ["on", "off", "failed", "needs_restart"].flatMap((state) =>
  yesNo.flatMap((enabled) =>
    yesNo.flatMap((enabled_next_start) => live.map((live) => ({ name: "test", state, enabled, enabled_next_start, live })))
  )
);
// The same button of two plugins counts once
const actions = [...new Map(plugins.flatMap(getPluginActions).map((action) => [action.question, action])).values()];
const errors = Object.keys(STATUS_CODES).map(Number).filter((status) => status >= 400);
const reasons = ["a reason"];
const bodies = [
  { details: { plugin: "other" } },
  { error: "Sorry", details: { reasons } },
  { error: "Sorry", details: { plugin: "other" } },
  ...["on", "failed", "needs_restart", "new"].map((state) => ({ error: "Sorry", details: { state, reasons } })),
  { error: "Sorry", details: "text" },
  { error: "Sorry", details: null },
  { error: "Sorry" },
  { message: "Sorry" },
  "<html>Sorry</html>",
  "",
  null,
  [],
];

test("a live change is offered only when Caldera allows it, and every plugin can be changed in some way", () => {
  expect(plugins.length).toBe(128);
  let refused = 0;
  for (const plugin of plugins) {
    const what = JSON.stringify(plugin);
    const labels = getPluginActions(plugin).map(({ label }) => label);
    const [now, later] = [(label) => !label.includes("next start"), (label) => label.includes("next start")];
    const allowed = plugin.enabled ? [["off", "Turn off"], ["reload", "Reload"]] : [["on", "Turn on"]];
    if (plugin.state === "failed" && !plugin.enabled) allowed.push(["off", "Turn off"]);
    expect(labels.filter(now), what).toEqual(allowed.filter(([word]) => plugin.live.includes(word)).map(([, label]) => label));
    // Caldera refuses to start software that nobody at the server chose, now and at the next start
    const isRefused = plugin.state === "off" && !plugin.enabled && !plugin.enabled_next_start && !plugin.live.includes("on");
    expect(needsSomeoneAtServer(plugin), what).toBe(isRefused);
    expect(!labels.length, what).toBe(isRefused);
    refused += isRefused;
    expect(labels.filter(later).length, what).toBeLessThan(2);
  }
  expect(refused).toBe(4);
  expect(getPluginActions({ ...plugins[0], name: "magma" })).toEqual([]);
});

test("a plugin that failed or needs a restart always says why, and no other one does", () => {
  const states = Object.keys(PLUGIN_STATES);
  expect([...new Set(plugins.map(({ state }) => state))].sort()).toEqual(states.sort());
  let explained = 0;
  for (const plugin of plugins) {
    for (const given of [undefined, [], reasons]) {
      const what = `${JSON.stringify(plugin)} ${given}`;
      const why = explainPluginState(plugin, given);
      expect(!!why, what).toBe(["failed", "needs_restart"].includes(plugin.state));
      if (!why) continue;
      expect(why.text.length, what).toBeGreaterThan(20);
      expect(why.reasons, what).toEqual(given ?? []);
      if (plugin.state === "needs_restart" && !given?.length) {
        // The saved choice is what runs, so something else must be wrong
        const isSaved = plugin.enabled === plugin.enabled_next_start;
        expect(/may still be running/.test(why.text), what).toBe(isSaved);
        expect(/can't finish .* while it runs/.test(why.text), what).toBe(!isSaved && !plugin.live.length);
      }
      // A text that announces reasons needs some
      expect(why.text.endsWith(":"), what).toBe(!!given?.length);
      explained += 1;
    }
  }
  expect(explained).toBe(192);
});

test("success is claimed only when the answer proves it", () => {
  const answers = [...plugins.flatMap((plugin) => yesNo.flatMap((saved) => [{ ...plugin, saved }, { ...plugin, saved, reasons }])), {}, "<html></html>", "", null];
  let proofs = 0;
  for (const action of actions) {
    for (const answer of answers) {
      const what = `${action.label} ${JSON.stringify(answer)}`;
      const { type, text } = explainAnswer(answer, "test", action);
      const isLoaded = answer?.state === "on" || (answer?.state === "needs_restart" && answer.enabled);
      // Caldera gives reasons for a plugin that is on only when it could not load everything of it
      const isWhole = answer?.state !== "on" || !answer.reasons;
      const isProved = isWhole && (action.reload ? isLoaded : answer?.state === (action.wanted ? "on" : "off") && answer.saved);
      expect(type === "is-success", what).toBe(isProved);
      expect(text, what).not.toMatch(/undefined|null|\[object/);
      proofs += isProved;
    }
  }
  expect(proofs).toBeGreaterThan(0);
});

// Every answer to a change that worked, with every list that Caldera can add to it
test("what Caldera says beside the state is never lost", () => {
  const notLoaded = ['ability "ab-1"', 'adversary "ab-2"'];
  const lists = [{ reasons }, { reasons: ["one", "two"] }, { reasons: [], not_loaded: notLoaded }, { reasons, not_loaded: notLoaded }];
  let shown = 0;
  for (const action of actions) {
    for (const plugin of plugins) {
      for (const saved of yesNo) {
        for (const list of lists) {
          const what = `${action.label} ${JSON.stringify(plugin)} ${saved} ${JSON.stringify(list)}`;
          const { type, reasons: lines } = explainAnswer({ ...plugin, saved, ...list }, "test", action);
          expect(lines.slice(0, list.reasons.length), what).toEqual(list.reasons);
          expect(lines.slice(list.reasons.length).map((line) => line.split(" was left out")[0]), what).toEqual(list.not_loaded ?? []);
          if (list.not_loaded) expect(type, what).not.toBe("is-success");
          shown += lines.length;
        }
      }
    }
  }
  expect(shown).toBeGreaterThan(0);
});

test("a choice that is not in the settings file is never hidden", () => {
  const switches = actions.filter(({ reload }) => !reload);
  expect(switches.length).toBeGreaterThan(3);
  for (const action of switches) {
    for (const plugin of plugins) {
      for (const saved of yesNo) {
        const what = `${action.label} ${JSON.stringify(plugin)} ${saved}`;
        const { type, text } = explainAnswer({ ...plugin, saved, reasons }, "test", action);
        expect(text.includes("could not be written to the settings file"), what).toBe(!saved);
        if (!saved) expect(type, what).toBe("is-warning");
      }
    }
  }
});

// Every error that HTTP knows, with every kind of body
test("no refusal looks like success, and a reason is never lost", () => {
  expect(errors.length).toBeGreaterThan(30);
  for (const status of [undefined, ...errors]) {
    for (const data of bodies) {
      for (const action of actions) {
        const what = `${status} ${JSON.stringify(data)} ${action.label}`;
        const error = Object.assign(new Error(), status && { response: { status, data } });
        const result = explainError(error, "test", action);
        expect(["is-danger", "is-warning"], what).toContain(result.type);
        expect(result.text.length, what).toBeGreaterThan(20);
        expect(result.text, what).not.toMatch(/undefined|null|\[object/);
        // What uses the plugin, only the reasons of Caldera may say
        expect(new Set(result.text.match(/"[^"]*"/g) ?? ['"test"']), what).toEqual(new Set(['"test"']));
        const hasAnswer = status && status < 502 && status !== 401;
        if (hasAnswer) expect(result.reasons, what).toEqual(data?.details?.reasons);
        expect(!!result.isOpen, what).toBe(!status || status >= 502);
      }
    }
  }
});
