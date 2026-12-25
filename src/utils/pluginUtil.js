const onOff = (isOn) => (isOn ? "on" : "off");
const toSentence = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);

// The page of a plugin
export const pluginPath = (name) => `/plugins/${encodeURIComponent(name)}`;

export const PLUGIN_STATES = {
  on: { label: "on", type: "is-success" },
  off: { label: "off" },
  failed: { label: "failed to start", type: "is-danger" },
  needs_restart: { label: "needs a restart", type: "is-warning" },
};

/**
 * The start of a plugin without live support may install software. Caldera then refuses to turn it on from a page.
 */
export function needsSomeoneAtServer({ state, enabled, enabled_next_start, live = [] }) {
  return state === "off" && !enabled && !enabled_next_start && !live.includes("on");
}

/**
 * Why a plugin failed or needs a restart, for its line in the list
 * @param {string[]} reasons - what Caldera said when the plugin got into this state. The list of plugins does not hold it.
 * @returns {{text: string, reasons: string[]} | undefined} undefined when the state needs no words
 */
export function explainPluginState({ state, enabled, enabled_next_start, live = [] }, reasons = []) {
  if (state === "failed") {
    return { text: reasons.length ? "It could not be started:" : "It could not be started. The server log says why.", reasons };
  }
  if (state !== "needs_restart") return undefined;
  if (reasons.length) return { text: "Caldera has to be restarted, because:", reasons };
  if (enabled === enabled_next_start) return { text: "Part of it may still be running. The server log says more.", reasons };
  return { text: live.length ? "What runs now is not the saved choice." : "Caldera can't finish this change while it runs.", reasons };
}

/**
 * What a red user can do with a plugin. Without live support, only the choice for the next start is left.
 * @returns {{label: string, question: string, wanted: boolean, reload?: boolean}[]}
 */
export function getPluginActions(plugin) {
  const { name, state, enabled, enabled_next_start, live = [] } = plugin;
  // The web interface itself. Caldera always turns it on.
  if (name === "magma" || needsSomeoneAtServer(plugin)) return [];

  const actions = [];
  const canSwitch = live.includes(onOff(!enabled));
  if (canSwitch) {
    actions.push({
      label: `Turn ${onOff(!enabled)}`,
      wanted: !enabled,
      question: enabled
        ? `Turn off "${name}"? Its pages and abilities disappear for everyone on this server. Agents stay connected and nobody is logged out.`
        : `Turn on "${name}"? Caldera keeps running. Its pages and abilities become available to everyone on this server.`,
    });
  }
  if (enabled && live.includes("reload")) {
    actions.push({
      label: "Reload",
      wanted: true,
      reload: true,
      question: `Reload "${name}" from disk? It is off for a moment. Changes to its web page still need a new build of the web interface.`,
    });
  }
  if (state === "failed" && !enabled && live.includes("off")) {
    actions.push({
      label: "Turn off",
      wanted: false,
      question: `Turn off "${name}"? It could not be started. What is left of that start is taken away, and it stays off at the next start.`,
    });
  } else if (!canSwitch || enabled_next_start !== enabled) {
    actions.push({
      label: `Turn ${onOff(!enabled_next_start)} at next start`,
      wanted: !enabled_next_start,
      question: canSwitch
        ? `"${name}" stays ${onOff(enabled)} for now. Your choice is saved and applies at the next start.`
        : `"${name}" can't be changed while Caldera runs. Your choice is saved and applies at the next start.`,
    });
  }
  return actions;
}

/**
 * The message for an answer of Caldera. It says "done" only when the answer shows it.
 * @returns {{type: string, text: string, reasons: string[]}}
 */
export function explainAnswer(answer, name, action) {
  const { state, saved, reasons = [], not_loaded: leftOut = [] } = answer ?? {};
  const message = explainState(answer ?? {}, name, action);
  const isDone = message.type === "is-success";
  const warnings = [];
  if (saved === false && !action.reload) {
    warnings.push(
      isDone
        ? "The change works now, but could not be written to the settings file. After a crash the old choice comes back."
        : "But the choice could not be written to the settings file, so a restart may bring back the old one."
    );
  }
  // A plugin that is on needs no restart, so its reasons are the files that could not be loaded
  if (leftOut.length || (isDone && state === "on" && reasons.length)) warnings.push("Not everything in it could be loaded:");
  // In another state these files and the reasons for a restart come in one list
  else if (isDone && reasons.length) warnings.push("Caldera also says:");
  return {
    type: warnings.length ? "is-warning" : message.type,
    text: [message.text, ...warnings].join(" "),
    reasons: [...reasons, ...leftOut.map((part) => `${part} was left out, because something that you cannot see has its id`)],
  };
}

function explainState({ state, enabled, enabled_next_start }, name, { wanted, reload }) {
  const needsRestart = state === "needs_restart";

  // Caldera also says "needs a restart" when only the choice for the next start is different
  if (needsRestart && (reload ? !enabled : enabled === wanted)) {
    return {
      type: "is-warning",
      text: `"${name}" is ${onOff(enabled)}, but part of it is still running. Restart Caldera to finish.`,
    };
  }
  if (state === onOff(wanted) || (reload && needsRestart)) {
    return { type: "is-success", text: reload ? `"${name}" was loaded again from disk.` : `"${name}" is ${state}.` };
  }
  if (!reload && enabled_next_start === wanted) {
    return {
      type: "is-info",
      text: `"${name}" is ${onOff(enabled)} now. It will be ${onOff(wanted)} after the next start of Caldera.`,
    };
  }
  return {
    type: "is-warning",
    text: `Caldera did not say that "${name}" was changed. The list shows what runs now.`,
  };
}

/**
 * The message for a change that Caldera refused or could not finish
 * @returns {{type: string, text: string, reasons?: string[], isOpen?: boolean}} isOpen: the change may still finish
 */
export function explainError(error, name, { reload }) {
  const { status, data } = error.response ?? {};
  // A proxy in front of Caldera answers with 502 to 504 when Caldera does not
  if (!status || status > 501) {
    return { type: "is-warning", text: "Caldera did not answer. The change may still finish.", isOpen: true };
  }

  const { state, reasons } = data?.details ?? {};
  if (status === 500) {
    const texts = {
      on: `"${name}" could not be started with the new code, and the change was undone. The old code runs again.`,
      failed: `"${name}" could not be started, and the change was undone. It is off now.`,
      needs_restart: `"${name}" could not be ${reload ? "reloaded" : "changed"}, and not everything could be undone. Restart Caldera to finish.`,
    };
    return {
      type: "is-danger",
      text: texts[state] ?? `Caldera ran into an error while it changed "${name}". The list shows what runs now.`,
      reasons,
    };
  }
  if (status === 401) {
    return { type: "is-danger", text: "Nothing was changed, because you are no longer logged in. Log in again." };
  }
  // Every other refusal has reasons. Caldera does not always say which plugin is changing.
  if (status === 409 && !reasons) {
    return { type: "is-warning", text: `${toSentence(data?.error ?? "Caldera is busy")} Try again in a moment.` };
  }
  return {
    type: "is-danger",
    text: `"${name}" was not changed. ${toSentence(data?.error ?? `Caldera answered with error ${status}`)}`,
    reasons,
  };
}
