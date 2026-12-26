// Every cell stays text, whatever list sign the spreadsheet program has. Some start a cell also after a ";", a tab or a line
// break in the text.
const BEFORE_A_WORD = /(^[;\s"]*|[;\s"]+)([=+\-@＝＋－＠]?)/g;
const STARTS_A_CELL = /[;\t\r\n]/;

function toCell(value) {
  const text = String(value ?? "").replace(BEFORE_A_WORD, (all, before, sign, position) => (
    sign && (position === 0 || STARTS_A_CELL.test(before)) ? `${before}'${sign}` : all
  ));
  return `"${text.replaceAll('"', '""')}"`;
}

// The text of a CSV file. Every export of the pages is written with it.
export const toCsv = (rows) => rows.map((row) => row.map(toCell).join(",")).join("\r\n");
