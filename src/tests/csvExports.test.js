import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";

import { explore, prepare, views } from "./explore";
import { toCsv } from "@/utils/csv";

// A text of an operation stays text in every CSV file, whatever list sign the spreadsheet program has. The test opens
// every view, clicks on everything, and reads each CSV file that a page makes with each list sign.
const LIST_SIGNS = [",", ";", "\t"];
const FORMULA_SIGNS = ["=", "+", "-", "@", "＝", "＋", "－", "＠"];
const isFormula = (cell) => FORMULA_SIGNS.includes(cell.trimStart()[0]);

// Reads like a spreadsheet: quotes count only at the start of a cell, what follows the last one belongs to the cell
function readCsv(text, listSign) {
  const rows = [[""]];
  let isQuoted = false;
  let isStart = true;
  for (let i = 0; i < text.length; i += 1) {
    const sign = text[i];
    const row = rows.at(-1);
    if (isQuoted && sign === '"' && text[i + 1] === '"') {
      row[row.length - 1] += sign;
      i += 1;
    } else if (isQuoted && sign === '"') isQuoted = false;
    else if (isQuoted) row[row.length - 1] += sign;
    else if (isStart && sign === '"') {
      isQuoted = true;
      isStart = false;
    } else if (sign === listSign) {
      row.push("");
      isStart = true;
    } else if (sign === "\n" || sign === "\r") {
      if (sign === "\r" && text[i + 1] === "\n") i += 1;
      rows.push([""]);
      isStart = true;
    } else {
      row[row.length - 1] += sign;
      isStart = false;
    }
  }
  return rows;
}

test("the reader tells the list signs apart", () => {
  const text = '"a;=1","b ""c"""\r\nd\t=2,';
  expect(readCsv(text, ",")).toEqual([["a;=1", 'b "c"'], ["d\t=2", ""]]);
  expect(readCsv(text, ";")).toEqual([["a;=1,\"b \"\"c\"\"\""], ["d\t=2,"]]);
  expect(readCsv("a;=1", ";")).toEqual([["a", "=1"]]);
  expect(readCsv(text, "\t")).toEqual([['a;=1,"b ""c"""'], ["d", "=2,"]]);
});

// Every text of up to `length` of these pieces
const combine = (pieces, length) => (length ? ["", ...pieces].flatMap((piece) => combine(pieces, length - 1).map((rest) => piece + rest)) : [""]);

test.each(FORMULA_SIGNS)("%s starts no cell, wherever it stands", (formulaSign) => {
  const texts = [...new Set(combine([formulaSign, ";", "\t", "\r", "\n", '"', ",", " ", "a"], 4))];
  expect(texts.length).toBeGreaterThan(5000);
  const faults = [];
  for (const text of texts) {
    // First and last in a row, beside itself and a word
    const rows = [[text, text, "a"], ["a", text], [text, text]];
    const csv = toCsv(rows);
    LIST_SIGNS.forEach((listSign) => readCsv(csv, listSign).flat().some(isFormula) && faults.push([text, listSign]));
    // Nothing else changes
    if (JSON.stringify(readCsv(csv, ",")).replaceAll("'", "") !== JSON.stringify(rows)) faults.push([text, "changed"]);
  }
  expect(faults).toEqual([]);
}, 60000);

test("values that are no text, and an ordinary command", () => {
  const command = "ls -la /tmp; echo a=b | grep \"a\"";
  expect(readCsv(toCsv([[null, undefined, 0, false, command]]), ",")).toEqual([["", "", "0", "false", command]]);
});

test("a long text is written at once", () => {
  const start = performance.now();
  [" ", "\n", ";", '"', "=", "\n="].forEach((piece) => toCsv([[`${piece.repeat(500000)}a`]]));
  expect(performance.now() - start).toBeLessThan(5000);
});

describe("the files of the pages", () => {
  const sources = import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**"], { query: "?raw", import: "default", eager: true });
  const source = Object.values(sources).join("\n");
  // A page compares some words, such as "running", with its own, and reads the times
  const isKept = (text) => !text || source.includes(`"${text}"`) || /^\d{4}-\d\d-\d\d|^[\d* ]+$/.test(text);
  const START = `=1;=2\t+3\r\n-4\r@5\n＝6; "=7`;
  const spoil = (value) => {
    if (Array.isArray(value)) return value.map(spoil);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, spoil(child)]));
    return typeof value === "string" && !isKept(value) ? START + value : value;
  };
  // A window can ask which kind of file it makes. After each click, every choice of the windows is tried with its buttons
  const tryChoices = () => document.querySelectorAll(".modal input[type=radio]").forEach((choice) => {
    choice.click();
    choice.closest(".modal").querySelectorAll("footer button:enabled").forEach((button) => button.click());
  });
  const files = {};
  const keep = (content) => {
    const text = content.replace(/^\ufeff/, "");
    (files[text.split(/\r?\n/)[0]] ??= new Set()).add(text);
  };
  let writers;

  beforeAll(async () => {
    prepare();
    // A CSV file is one by its type or by its name
    writers = Object.keys(sources).filter((file) => /text\/csv|\.csv\b|\(\w+, "csv"/.test(sources[file]));
    const contents = new WeakMap();
    vi.stubGlobal("Blob", class extends Blob {
      constructor(parts, options) {
        super(parts, options);
        contents.set(this, parts.join(""));
        if (/csv/.test(options?.type)) keep(contents.get(this));
      }
    });
    const addresses = new Map();
    const createObjectURL = (blob) => {
      const address = `blob:${addresses.size}`;
      addresses.set(address, contents.get(blob));
      return address;
    };
    Object.assign(URL, { createObjectURL, revokeObjectURL: () => {} });
    HTMLAnchorElement.prototype.click = function click() {
      if (/\.csv$/i.test(this.download)) keep(addresses.get(this.href) ?? decodeURIComponent(this.href.replace(/^data:[^,]*,/, "")));
    };
    for (const view of Object.values(views)) await explore(view, tryChoices, undefined, { answer: (path, data) => spoil(data), isFromTheEnd: true });
    await flushPromises();
  }, 300000);

  test("each place that makes one was reached", () => {
    // 2 today
    expect(writers.length).toBeGreaterThanOrEqual(2);
    expect(Object.keys(files)).toHaveLength(writers.length);
  });

  test("no cell is a formula", () => {
    Object.values(files).flatMap((texts) => [...texts]).forEach((text) => {
      const rows = readCsv(text, ",");
      // Each row has as many cells as the first one, and the texts of the server are in them
      expect(new Set(rows.map((row) => row.length)).size).toBe(1);
      expect(rows.flat().filter((cell) => cell.replaceAll("'", "").includes(START)).length).toBeGreaterThanOrEqual(5);
      LIST_SIGNS.forEach((listSign) => expect(readCsv(text, listSign).flat().filter(isFormula)).toEqual([]));
    });
  });
});
