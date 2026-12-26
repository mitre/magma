import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";
import { parse } from "yaml";

import { explore, isChange, prepare, views } from "./explore";

// What a page saves as a file can be read again, whatever words it holds: a command has commas, quotes and more than one line.
// The test finds the pages, the buttons that save a file, and the files itself.
beforeAll(prepare);

const nameOf = (file) => file.match(/(\w+)\.vue$/)[1];
const WORDS = 'one, "two"; it\'s: #3\nlast line';

// Every cell of a table, as a spreadsheet reads it
function parseTable(text) {
  const rows = [[""]];
  let isQuoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const sign = text[index];
    const row = rows.at(-1);
    if (sign === '"' && isQuoted && text[index + 1] === '"') row[row.length - 1] += text[index += 1];
    else if (sign === '"' && (isQuoted || row.at(-1) === "")) isQuoted = !isQuoted;
    else if (sign === "," && !isQuoted) row.push("");
    else if (/[\r\n]/.test(sign) && !isQuoted) {
      if (sign === "\r" && text[index + 1] === "\n") index += 1;
      rows.push([""]);
    } else row[row.length - 1] += sign;
  }
  if (isQuoted) throw new Error("A quote is not closed");
  const width = rows[0].length;
  const wrong = rows.findIndex((row) => row.length !== width);
  if (wrong >= 0) throw new Error(`Line ${wrong + 1} has ${rows[wrong].length} cells, and the first line has ${width}`);
  return rows;
}
const readTexts = (data) => (data && typeof data === "object" ? Object.values(data).flatMap(readTexts) : [String(data)]);
const readers = { csv: parseTable, json: JSON.parse, yaml: parse };

// The words of the server, without those that name an object or mean something for the page
const isFree = (key) => ["command", "plaintext_command", "description", "host", "value"].includes(key);
const spoil = (path, data) => JSON.parse(JSON.stringify(data), (key, value) => (typeof value === "string" && isFree(key) ? `${value} ${WORDS}` : value));

// The test browser has no blob.text()
const readText = (blob) => new Promise((resolve, reject) => {
  const reader = Object.assign(new FileReader(), { onload: () => resolve(reader.result), onerror: () => reject(reader.error) });
  reader.readAsText(blob);
});

const kinds = new Set();
test.each(Object.keys(views))("%s saves files that can be read again", async (file) => {
  const saved = [];
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (blob) => { saved.push({ blob }); return `blob:${saved.length - 1}`; }, revokeObjectURL: () => {} }));
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function save() {
    if (!this.hasAttribute("download")) return;
    const [, index] = this.href.match(/^blob:(\d+)$/) ?? [];
    if (index) saved[index].name = this.download;
    else if (this.href.startsWith("data:")) saved.push({ name: this.download, text: decodeURIComponent(this.href.replace(/^.*?,/, "")) });
  });
  const wrong = [];
  const refuse = (method, url) => (!isChange(method, url) || /report|event-logs/.test(url) ? undefined : new Error("refused"));
  // A window can offer several kinds of file
  let count = 0;
  const onAction = async (repeat, element) => {
    if (saved.length === count) return;
    for (const choice of element.closest(".modal")?.querySelectorAll("input[type=radio]") ?? []) {
      choice.click();
      await flushPromises();
      await repeat();
    }
    count = saved.length;
  };
  for (const isFilledIn of [false, true]) await explore(views[file], () => {}, undefined, { answer: spoil, refuse, onAction, isFilledIn });
  for (const { blob, name, text } of saved) {
    // Without the name of the object: "results.csv"
    const kind = `${nameOf(file)}: ${name.match(/[\w-]*\.\w+$/)[0].split("_").at(-1)}`;
    kinds.add(kind);
    try {
      if (/undefined|null|\[object/.test(name)) throw new Error("The file has no name");
      const content = readers[name.split(".").at(-1)](text ?? await readText(blob));
      // A field with one line drops the line breaks when explore() writes "text" into it
      const broken = readTexts(content).filter((words) => words.includes("last line") && !words.includes(WORDS) && !words.endsWith("text"));
      if (broken.length) throw new Error(`Some words are not the same: ${broken[0]}`);
    } catch (error) {
      wrong.push(`${kind}: ${error.message}`);
    }
  }
  click.mockRestore();
  expect([...new Set(wrong)]).toEqual([]);
}, 300000);

test("the files were found", () => {
  // As many as today. Lower it only with a reason.
  expect([...kinds].sort()).toEqual(expect.arrayContaining([
    "AdversariesView: Zones.yaml", "FactSourcesView: Facts.json", "OperationsView: csv.csv", "OperationsView: event-logs.json",
    "OperationsView: report.json", "OperationsView: results.csv",
  ]));
});
