export { getLinkStatus, LINK_STATUSES };

// What stands in place of the output of a command, by the state of its request
export const OUTPUT_TEXTS = { loading: "Loading…", failed: "Could not be loaded", "": "Nothing to show" };

// The states of an operation: Operation.States of core, app/objects/c_operation.py
const OPERATION_STATES = {
  running: "Running",
  run_one_link: "Running One Link",
  paused: "Paused",
  cleanup: "Cleaning Up",
  out_of_time: "Out of Time",
  finished: "Finished",
};

export const nameOperationState = (state) => (Object.hasOwn(OPERATION_STATES, state) ? OPERATION_STATES[state] : state);

const LINK_STATUSES = {
  0: "success",
  "-1": "paused",
  1: "failed",
  "-2": "discarded",
  "-3": "collect",
  "-4": "untrusted",
  "-5": "visible",
  124: "timeout",
};

const LINK_COLORS = {
  0: "#4a9",
  "-1": "#ffc500",
  1: "#c31",
  "-2": "#a05195",
  "-3": "#ffb000",
  "-4": "white",
  "-5": "#f012be",
  124: "cornflowerblue",
};

// An agent can answer with any number. Core counts each one that has no name as failed: Link.result_state
const FAILED = 1;

function getLinkStatus(link) {
  const status = Object.hasOwn(LINK_STATUSES, link.status) ? link.status : FAILED;
  return { color: LINK_COLORS[status], text: LINK_STATUSES[status] };
}
