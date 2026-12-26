import { findVariables } from "./profileSteps";

/*
 * The values that the fact sources hold for the variables of an ability, for the ticks in the step form.
 */

// Requirements of an ability that no value of a step can meet: the agent, or its computer, has to find the value
const FOUND_ONLY = ["paw_provenance", "reachable", "reported_by_agent"];

export function findTraits(ability) {
  return [...new Set(Object.values(findVariables(ability)).flat())];
}

export function isFoundOnly(ability, trait) {
  return (ability?.requirements ?? []).some(({ module, relationship_match }) =>
    FOUND_ONLY.includes(module.split(".").pop()) && relationship_match.some(({ source }) => source === trait));
}

// Each value once, the highest score first. Facts without a value are left out.
export function listValues(source, trait) {
  const scores = new Map();
  source.facts.filter((fact) => fact.trait === trait).forEach(({ value, score }) => {
    // The server cuts the spaces around a value off, too
    const text = String(value ?? "").trim();
    if (text) scores.set(text, Math.max(score, scores.get(text) ?? score));
  });
  return [...scores].map(([value, score]) => ({ value, score })).sort((a, b) => b.score - a.score);
}

// The sources that hold a value for one of these variables, with how many. "basic" comes first, as for a new operation.
export function listSources(sources, traits) {
  return sources
    .map((source) => ({ source, count: traits.flatMap((trait) => listValues(source, trait)).length }))
    .filter(({ count }) => count)
    .sort((a, b) => (b.source.name === "basic") - (a.source.name === "basic") || a.source.name.localeCompare(b.source.name));
}
