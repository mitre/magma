import { readFileSync } from "node:fs";

// Whom a person can write to. The test finds the addresses in the page, in the parts, and in those of the plugins next to it.
const PROJECT = "caldera.apache.org";

const html = readFileSync("index.html", "utf8");
const sources = import.meta.glob(["../**/*.{vue,js}", "!../plugins/**", "!./**", "../../../*/gui/**/*.vue"], { query: "?raw", import: "default", eager: true });

test("every mail address is one of the project", () => {
  const addresses = Object.entries({ ...sources, "index.html": html }).flatMap(([file, text]) => [...text.matchAll(/[\w.+-]+@([\w-]+(\.[\w-]+)+)/g)].map(([address, place]) => ({ file, address, place })));
  expect(addresses.filter(({ place }) => place !== PROJECT)).toEqual([]);
  // As many as today. Lower it only with a reason.
  expect(addresses.length).toBeGreaterThanOrEqual(1);
});
