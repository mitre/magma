import { getLinkStatus } from "./operationUtil";

// What the commands of an operation can be filtered by. Each one reads what the table shows of a command.
const FIELDS = [
  { id: "status", name: "Status", read: (link) => getLinkStatus(link).text },
  { id: "abilityName", name: "Ability", read: ({ ability }) => ability.name },
  { id: "tactic", name: "Tactic", read: ({ ability }) => ability.tactic },
  { id: "paw", name: "Agent", read: ({ paw }) => paw },
  { id: "host", name: "Host", read: ({ host }) => host },
];

const { compare } = new Intl.Collator(undefined, { numeric: true });

// A command without a host, for example, has an empty cell, and that can be chosen too
const readValue = (field, link) => field.read(link) ?? "";
const fits = (field, link, choices) => !choices[field.id].length || choices[field.id].includes(readValue(field, link));

// The chosen values of each field: { status: [], host: ["host-1"], ... }
export const noChoices = () => Object.fromEntries(FIELDS.map(({ id }) => [id, []]));

export const filterLinks = (links, choices) => links.filter((link) => FIELDS.every((field) => fits(field, link, choices)));

/*
 * The fields with the values that these commands have now: [{ id, name, chosen, values: [{ value, count }] }]
 * `count` is how many commands have the value and fit the choices in the other fields. A chosen value is in the list even if
 * no command has it any more, so that it can be taken away.
 */
export function listFields(links, choices) {
  const counts = FIELDS.map(({ id }) => new Map(choices[id].map((value) => [value, 0])));
  for (const link of links) {
    const misfits = FIELDS.filter((field) => !fits(field, link, choices));
    FIELDS.forEach((field, index) => {
      const value = readValue(field, link);
      const isCounted = misfits.every((misfit) => misfit === field);
      counts[index].set(value, (counts[index].get(value) ?? 0) + (isCounted ? 1 : 0));
    });
  }
  return FIELDS.map(({ id, name }, index) => ({
    id, name, chosen: choices[id],
    values: [...counts[index]].map(([value, count]) => ({ value, count })).sort((a, b) => compare(a.value, b.value)),
  }));
}
