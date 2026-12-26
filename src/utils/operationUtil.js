export { getLinkStatus, LINK_STATUSES };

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

function getLinkStatus(link) {
  return {
    color: LINK_COLORS[link.status.toString()],
    text: LINK_STATUSES[link.status.toString()],
  };
}
