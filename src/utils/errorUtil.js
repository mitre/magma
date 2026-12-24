import { toast } from "bulma-toast";

// For errors that have no place on the page any more
export function showError(text) {
  toast({
    // As text, because it holds words of the server
    message: document.createTextNode(text),
    type: "is-danger",
    dismissible: true,
    pauseOnHover: true,
    duration: 8000,
    position: "bottom-right",
  });
}

// Says in plain words why a request failed, with at most so many characters of the server. The result is text, never page code.
export function describeError(error, most = 300) {
  if (!error.response) return error.request ? "The server does not answer." : error.message;
  const { status, data } = error.response;
  if (status === 401) return "You are not logged in any more.";
  const reasons = data !== null && typeof data === "object" ? collectText(data) : [];
  const all = reasons.join(" ");
  const reason = all.length > most ? `${all.slice(0, most)}…` : all;
  if (status === 403) return `The server refused this. ${reason}`.trim();
  return reason || `The server answered with error ${status}.`;
}

// False when there was no answer, or when the server broke off: then the change may have been made all the same.
export function isRefused(error) {
  return Boolean(error.response) && error.response.status < 500;
}

// For a change that the server did not make: describeFailure(error, "operation", "deleted")
export function describeFailure(error, thing, done) {
  const result = isRefused(error) ? `The ${thing} was not ${done}.` : `It is not known whether the ${thing} was ${done}.`;
  return `${result} ${describeError(error)}`;
}

// The server puts its messages at different depths: { error, details } or { json: { field: [message] } }.
// It counts the steps of a profile from 0: { json: { atomic_ordering: { 0: [message] } } }
function collectText(value, field = "") {
  if (value === null || typeof value !== "object") return typeof value === "string" ? [value] : [];
  return Object.entries(value).flatMap(([name, child]) => {
    const texts = collectText(child, name);
    const isStep = field === "atomic_ordering" && !Array.isArray(value) && /^\d+$/.test(name);
    return isStep ? texts.map((text) => `Step ${Number(name) + 1}: ${text}`) : texts;
  });
}
