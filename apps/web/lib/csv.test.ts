import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dateOrder, decode, isoDate, readDegrees } from "./csv";

const HEAD = "Email,Name,Title,Kind,Date,Certificate number\r\n";

test("reads what spreadsheets write", () => {
  const { rows, ignored } = readDegrees(`${HEAD}a@b.edu,"Rao, Asha ""Ash""",BSc,,2026-06-30,007\r\n\r\n,,,,,\r\nc@d.edu,Zoë,"MSc\nPhysics",Licence,30/06/2026,\r\n`);
  assert.deepEqual(rows.map((r) => [r.line, r.holderName, r.credentialTitle, r.credentialType, r.certificateNumber]), [
    [2, 'Rao, Asha "Ash"', "BSc", "degree", "007"], [5, "Zoë", "MSc\nPhysics", "license", ""],
  ]);
  assert.deepEqual(ignored, []);
  const european = readDegrees("Name;Notes;email;TITLE;date\nAsha;x, y;a@b.edu;BSc;1.2.2026");
  assert.deepEqual([european.rows[0].holderName, european.rows[0].issueDate, european.ignored], ["Asha", "1.2.2026", ["Notes"]]);
});

test("refuses files it would have to guess about", () => {
  assert.throws(() => readDegrees("Email,Name\na@b.edu,Asha"), /Missing: title, date/);
  assert.throws(() => readDegrees(HEAD), /no degrees/);
  assert.throws(() => readDegrees(`${HEAD}a@b.edu,Rao, Asha,BSc,,2026-06-30,7`), /Line 2 has more cells/);
  assert.throws(() => readDegrees(`${HEAD}a@b.edu,"Asha`), /never closed/);
  assert.throws(() => decode(new Uint8Array([0x4a, 0x6f, 0x73, 0xe9]).buffer), /CSV UTF-8/);
  assert.throws(() => decode(new Uint8Array([0x50, 0x4b, 3, 4]).buffer), /spreadsheet/);
});

test("works out which way round dates are, or says it can't", () => {
  const order = (...dates: string[]) => dateOrder(readDegrees(HEAD + dates.map((d) => `a@b.edu,A,B,,${d},`).join("\n")).rows);
  assert.deepEqual([order("2026-06-30"), order("01/02/2026", "30/06/2026"), order("6/30/2026"), order("01/02/2026"), order("5/5/2026")], [null, "day", "month", "both", "day"]);
  assert.deepEqual([isoDate("3/4/2026", "day"), isoDate("3/4/2026", "month"), isoDate("2026-04-03", "month"), isoDate("3/4/26", "day")], ["2026-04-03", "2026-03-04", "2026-04-03", "3/4/26"]);
});

test("the file we hand out has the columns we read", () => {
  const file = new Uint8Array(readFileSync(new URL("../public/provenance-degrees.csv", import.meta.url)));
  assert.throws(() => readDegrees(decode(file.buffer)), /no degrees under them/);
});
