import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { certificate, type SignedCopy } from "./certificate";

const font = (name: string) => readFileSync(new URL(`../public/fonts/${name}.ttf`, import.meta.url));
const fonts = { caslon: font("caslon"), sans: font("sans"), wide: font("wide"), devanagari: font("devanagari") };
const SEAL = "4f1d8a63b27ce90518d4730fa6c2be917a05e3489b6cf21d50847ea3c9f61b2e";
const copy = (name: string, title = "MSc “Physics”"): SignedCopy => ({
  id: "https://provenance.example/verify/5f6ca9af-30d8-4c1c-8b9e-b78cc2db2c19",
  name: title, awardedDate: "2024-01-01T00:00:00Z", issuer: { name: "Westmere University" },
  credentialSubject: { identifier: [{ identityHash: name }] }, proof: { created: "2026-12-24T10:00:00Z" },
});

test("the PDF carries the signed copy unchanged, and links to its check page", async () => {
  const signed = { ...copy("Maya Żółkiewska"), extra: ["é", 1] };
  const pdf = await PDFDocument.load(await certificate(signed, SEAL, fonts));
  assert.equal(pdf.getPageCount(), 1);
  assert.equal(pdf.getTitle(), "MSc “Physics”, Maya Żółkiewska");

  const files = pdf.catalog.lookup(PDFName.of("Names"), PDFDict).lookup(PDFName.of("EmbeddedFiles"), PDFDict).lookup(PDFName.of("Names")) as any;
  assert.equal((files.lookup(0) as PDFHexString).decodeText(), "signed copy.json");
  const stream = files.lookup(1, PDFDict).lookup(PDFName.of("EF"), PDFDict).lookup(PDFName.of("F")) as PDFRawStream;
  assert.deepEqual(JSON.parse(Buffer.from(decodePDFRawStream(stream).decode()).toString()), signed);

  const link = pdf.getPage(0).node.Annots()!.lookup(0, PDFDict).lookup(PDFName.of("A"), PDFDict).lookup(PDFName.of("URI")) as any;
  assert.equal(link.asString(), signed.id);
});

test("a name is printed whole or not at all", async () => {
  for (const name of ["Łukasz Đặng", "Σωκράτης", "Иван Петров", "Ana\u0301", "आशा राव", "डॉ. ज़ेबा Khan"]) await certificate(copy(name), null, fonts);
  for (const name of ["ராஜ்", "आशा 李", "李小龙", "محمد", "q\u0301"]) await assert.rejects(certificate(copy(name), null, fonts), /can’t print every letter/, name);
});

test("Hindi letters join as HarfBuzz joins them", async () => {
  const { create } = await import("fontkit");
  const face = create(fonts.devanagari) as import("fontkit").Font;
  // From: hb-shape --no-glyph-names devanagari.ttf. Each has a mark or a joined letter that is easy to misplace.
  for (const [name, expected] of [
    ["अर्जुन सिंह", "730,0 763,0 818,0 852,0 775,0 3,0 813,0 791,0 846,1 792,0"],
    ["उर्मिला", "736,0 811,0 781,0 852,66 785,0 810,0"],
    ["कीर्ति", "756,0 817,0 811,0 771,0 852,-24"],
  ]) {
    const { glyphs, positions } = face.layout(name);
    assert.equal(glyphs.map((g, i) => `${g.id},${Math.round(positions[i].xOffset)}`).join(" "), expected, name);
  }
});

test("the longest names and titles the API accepts still fit", async () => {
  await certificate(copy("W".repeat(200), "W".repeat(300)), SEAL, fonts);
  await certificate(copy("Wilhelmina ".repeat(18), "Philosophy and ".repeat(20)), SEAL, fonts);
  await certificate(copy("श्रीकृष्ण ".repeat(20), "विश्वविद्यालय ".repeat(20)), SEAL, fonts);
});
