export interface Row { line: number; candidateEmail: string; holderName: string; credentialTitle: string; credentialType: string; issueDate: string; certificateNumber: string }
export type Order = "day" | "month";

const COLUMNS = [["email", "candidateEmail"], ["name", "holderName"], ["title", "credentialTitle"], ["kind", "credentialType"], ["date", "issueDate"], ["certificate number", "certificateNumber"]] as const;
const OPTIONAL = ["kind", "certificate number"];
const KIND: Record<string, string> = { "": "degree", diploma: "degree", "degree or diploma": "degree", licence: "license", "professional licence": "license", "professional license": "license" };

/** The text of a CSV file, or a reason it can't be read safely. Guessing at old encodings would record misspelled names for good. */
export function decode(bytes: ArrayBuffer): string {
  const [a, b] = new Uint8Array(bytes);
  if (a === 0x50 && b === 0x4b) throw new Error("This is a spreadsheet, not a CSV file. In your spreadsheet, choose Save as or Download, then CSV UTF-8.");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes); // also drops the mark Excel puts first
  } catch {
    throw new Error("Some letters in this file can’t be read. Save it again as CSV UTF-8, so names keep their accents.");
  }
}

/** Splits a CSV into cells. Excel separates with semicolons or tabs in some countries. */
function split(text: string) {
  const heading = text.split(/\r|\n/, 1)[0];
  const mark = [",", ";", "\t"].reduce((best, m) => (heading.split(m).length > heading.split(best).length ? m : best));
  const rows: Array<{ line: number; cells: string[] }> = [];
  let cells: string[] = [], cell = "", quoted = false, line = 1, start = 1;
  const end = () => {
    cells.push(cell.trim());
    if (cells.some(Boolean)) rows.push({ line: start, cells });
    cells = []; cell = "";
  };
  text = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += c; i++; }
      else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === mark) { cells.push(cell.trim()); cell = ""; }
    else if (c === "\n") { end(); start = line; }
    else cell += c;
  }
  if (quoted) throw new Error(`A quotation mark that opens on line ${start} is never closed.`);
  end();
  return rows;
}

export function readDegrees(text: string): { rows: Row[]; ignored: string[] } {
  const [heading, ...body] = split(text);
  const names = heading?.cells.map((c) => c.toLowerCase()) ?? [];
  const missing = COLUMNS.filter(([name]) => !names.includes(name) && !OPTIONAL.includes(name)).map(([name]) => name);
  if (missing.length) throw new Error(`The first line must name the columns. Missing: ${missing.join(", ")}.`);
  const twice = COLUMNS.find(([name]) => names.indexOf(name) !== names.lastIndexOf(name));
  if (twice) throw new Error(`Two columns are called “${twice[0]}”. Remove one.`);
  if (!body.length) throw new Error("The file has column names but no degrees under them.");
  const longer = body.find((r) => r.cells.slice(names.length).some(Boolean));
  if (longer) throw new Error(`Line ${longer.line} has more cells than there are columns. Put quotation marks around text that contains commas.`);
  const rows = body.map(({ line, cells }) => {
    const row = Object.fromEntries(COLUMNS.map(([name, key]) => [key, cells[names.indexOf(name)] ?? ""]));
    const kind = row.credentialType.toLowerCase();
    return { ...row, line, credentialType: KIND[kind] ?? kind } as Row;
  });
  const known: readonly string[] = COLUMNS.map(([name]) => name);
  return { rows, ignored: heading.cells.filter((c) => c && !known.includes(c.toLowerCase())) };
}

const SLASHED = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

/** Spreadsheets rewrite dates in the local style. "both" means the file never shows whether the day or the month comes first. */
export function dateOrder(rows: Row[]): Order | "both" | null {
  const dates = rows.map((r) => SLASHED.exec(r.issueDate)).filter((m) => m !== null);
  if (!dates.length) return null;
  if (dates.some((m) => Number(m[1]) > 12)) return "day";
  if (dates.some((m) => Number(m[2]) > 12)) return "month";
  return dates.every((m) => Number(m[1]) === Number(m[2])) ? "day" : "both";
}

/** 30/06/2026 as 2026-06-30. Anything else is left for the server to refuse. */
export function isoDate(value: string, order: Order): string {
  const m = SLASHED.exec(value);
  if (!m) return value;
  const [day, month] = order === "day" ? [m[1], m[2]] : [m[2], m[1]];
  return `${m[3]}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}
