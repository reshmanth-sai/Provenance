import fontkit from "@pdf-lib/fontkit";
import {
  AFRelationship, LineCapStyle, LineJoinStyle, PDFDocument, PDFString, TextRenderingMode, appendBezierCurve, closePath, fill, lineTo, moveTo, popGraphicsState, pushGraphicsState, rgb,
  setFillingColor, setLineCap, setLineJoin, setLineWidth, setStrokingRgbColor, setTextRenderingMode, stroke, type PDFFont, type PDFOperator,
} from "pdf-lib";
import encodeQR from "qr";
import type { Font } from "fontkit";
import { POINTS, sealLines } from "./seal";

/** The parts of a signed copy that are printed. Everything on the page comes from the file inside it. */
export interface SignedCopy {
  id: string;
  name: string;
  awardedDate?: string;
  issuer: { name: string };
  credentialSubject: { identifier: Array<{ identityHash: string }> };
  proof: { created: string };
}

const [WIDTH, HEIGHT] = [841.89, 595.28]; // A4, on its side
const colour = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
// The light theme's colours, because paper is white.
const [PETROL, INK, SOFT] = ["#0F4456", "#10181C", "#46535A"].map((hex) => { const [r, g, b] = colour(hex); return rgb(r, g, b); });
const FOIL = ["#0F4456", "#2B8C8C", "#A9812F"].map(colour);
const tidy = (n: number) => Math.round(n * 100) / 100;

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** The one thing wrapping needs to know about a font. */
type Measured = Pick<PDFFont, "widthOfTextAtSize">;
interface Drawn extends Measured { outline: (text: string, x: number, y: number, size: number) => PDFOperator[] }

const DEVANAGARI = /\p{Script=Devanagari}/u;

/**
 * Hindi, Marathi and Nepali letters join and change places, which pdf-lib can't do, so they are drawn as shapes.
 * shortcut: shapes can't be selected or searched in the PDF. The signed copy attached to it has the text.
 */
async function drawn(bytes: ArrayBuffer | Uint8Array): Promise<{ font: Drawn; letters: Set<number> }> {
  const { create } = await import("fontkit"); // its joining matches HarfBuzz; @pdf-lib/fontkit's does not
  const face = create(new Uint8Array(bytes) as Buffer) as Font;
  return {
    letters: new Set(face.characterSet),
    font: {
      widthOfTextAtSize: (text, size) => (face.layout(text).advanceWidth * size) / face.unitsPerEm,
      outline(text, x, y, size) {
        const k = size / face.unitsPerEm;
        const out: PDFOperator[] = [];
        const { glyphs, positions } = face.layout(text);
        let pen = 0;
        glyphs.forEach((glyph, i) => {
          const { xOffset, yOffset, xAdvance } = positions[i];
          const at = (px: number, py: number): [number, number] => [x + (pen + xOffset + px) * k, y + (yOffset + py) * k];
          let [cx, cy] = [0, 0];
          for (const { command, args: a } of glyph.path.commands) {
            if (command === "moveTo") out.push(moveTo(...at(a[0], a[1])));
            else if (command === "lineTo") out.push(lineTo(...at(a[0], a[1])));
            else if (command === "bezierCurveTo") out.push(appendBezierCurve(...at(a[0], a[1]), ...at(a[2], a[3]), ...at(a[4], a[5])));
            // PDF has only cubic curves.
            else if (command === "quadraticCurveTo") out.push(appendBezierCurve(...at(cx + ((a[0] - cx) * 2) / 3, cy + ((a[1] - cy) * 2) / 3), ...at(a[2] + ((a[0] - a[2]) * 2) / 3, a[3] + ((a[1] - a[3]) * 2) / 3), ...at(a[2], a[3])));
            else out.push(closePath());
            if (a.length) [cx, cy] = a.slice(-2);
          }
          pen += xAdvance;
        });
        return out;
      },
    },
  };
}

/** Greedy lines, so a long title breaks between words. */
function wrap(text: string, font: Measured, size: number, width: number): string[] {
  const lines = [""];
  for (const word of text.split(" ")) {
    const longer = `${lines[lines.length - 1]} ${word}`.trim();
    if (font.widthOfTextAtSize(longer, size) <= width || !lines[lines.length - 1]) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

/**
 * A page to print or send, with the signed copy attached. `fingerprint` draws the same seal as the check page.
 * The print itself proves nothing, and says so: the code opens today's answer, and the attachment carries the signature.
 */
export async function certificate(copy: SignedCopy, fingerprint: string | null, fonts: Record<"caslon" | "sans" | "wide", ArrayBuffer | Uint8Array> & { devanagari?: ArrayBuffer | Uint8Array }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const caslon = await pdf.embedFont(fonts.caslon, { subset: true });
  const sans = await pdf.embedFont(fonts.sans, { subset: true });
  const wide = await pdf.embedFont(fonts.wide, { subset: true });
  const known = [caslon, sans, wide].map((font) => [font, new Set(font.getCharacterSet())] as const);

  const indic = fonts.devanagari && (await drawn(fonts.devanagari));

  /** A letter the font lacks would print as an empty box, so refuse instead of printing a wrong name. */
  // shortcut: Latin, Greek, Cyrillic and Devanagari only. Another script needs its own font, and a check of its joining against HarfBuzz.
  const dress = (raw: string, choices = known): { text: string; font: PDFFont | Drawn } => {
    const text = raw.normalize("NFC").replace(/\s+/g, " ").trim();
    if (indic && DEVANAGARI.test(text) && [...text].every((c) => indic.letters.has(c.codePointAt(0)!))) return { text, font: indic.font };
    // A mark still separate after NFC would print beside its letter, not on it.
    const font = /\p{M}/u.test(text) ? undefined : choices.find(([, letters]) => [...text].every((c) => letters.has(c.codePointAt(0)!)))?.[0];
    if (!font) throw new Error(`The PDF can’t print every letter in “${text}” yet. The signed copy does include them.`);
    return { text, font };
  };

  const holder = copy.credentialSubject.identifier[0].identityHash;
  pdf.setTitle(`${copy.name}, ${holder}`, { showInWindowTitleBar: true });
  pdf.setAuthor(copy.issuer.name);
  pdf.setSubject(`Check it at ${copy.id}`);
  pdf.setCreator("Provenance");
  pdf.setLanguage("en");

  const page = pdf.addPage([WIDTH, HEIGHT]);
  const line = (points: Array<[number, number]>) => points.map(([x, y], i) => (i ? lineTo : moveTo)(tidy(x), tidy(y)));

  // The braided border of the certificate on the home page.
  page.pushOperators(pushGraphicsState(), setStrokingRgbColor(FOIL[0][0], FOIL[0][1], FOIL[0][2]), setLineWidth(0.4), setLineJoin(LineJoinStyle.Round));
  const [near, far] = [20, 31];
  // Each line runs to the outer edge, which closes the corners.
  for (const at of [near, far, WIDTH - far, WIDTH - near]) page.pushOperators(...line([[at, near], [at, HEIGHT - near]]), stroke());
  for (const at of [near, far, HEIGHT - far, HEIGHT - near]) page.pushOperators(...line([[near, at], [WIDTH - near, at]]), stroke());
  const mid = (near + far) / 2, swing = (far - near) / 2 - 0.8;
  for (const [length, place] of [
    [WIDTH, (t: number, d: number) => [t, mid + d]], [WIDTH, (t: number, d: number) => [t, HEIGHT - mid + d]],
    [HEIGHT, (t: number, d: number) => [mid + d, t]], [HEIGHT, (t: number, d: number) => [WIDTH - mid + d, t]],
  ] as Array<[number, (t: number, d: number) => [number, number]]>) {
    const span = length - 2 * far, waves = Math.round(span / 20);
    for (const phase of [0, 1, 2, 3]) {
      const steps = waves * 12;
      page.pushOperators(...line(Array.from({ length: steps + 1 }, (_, i) => place(far + (span * i) / steps, swing * Math.sin((i / 12) * 2 * Math.PI + (phase * Math.PI) / 2)))), stroke());
    }
  }

  // The seal, in short pieces so the ink can change colour across it.
  if (fingerprint) {
    const [x, y, reach] = [WIDTH / 2, HEIGHT / 2 + 34, 208];
    const seal = sealLines(fingerprint);
    const PIECE = 11;
    page.pushOperators(setLineWidth(0.32), setLineCap(LineCapStyle.Round));
    for (let start = 0; start < seal.length; start += POINTS) {
      const at = (p: number): [number, number] => {
        const angle = (p / (POINTS - 1)) * Math.PI * 2 - Math.PI / 2;
        return [x + seal[start + p] * reach * Math.cos(angle), y - seal[start + p] * reach * Math.sin(angle)];
      };
      for (let p = 0; p < POINTS - 1; p += PIECE) {
        const [px, py] = at(p);
        const across = Math.min(1.999, Math.max(0, (px - x + (y - py)) / (2 * reach) + 0.5) * 2);
        const [from, to] = [FOIL[Math.floor(across)], FOIL[Math.floor(across) + 1]];
        // Two thirds of the way to white, so the words on top stay easy to read.
        const [r, g, b] = from.map((v, i) => tidy(1 - (1 - (v + (to[i] - v) * (across % 1))) * 0.42));
        page.pushOperators(setStrokingRgbColor(r, g, b), ...line(Array.from({ length: Math.min(PIECE, POINTS - 1 - p) + 1 }, (_, i) => at(p + i))), stroke());
      }
    }
  }
  page.pushOperators(popGraphicsState());

  /** Centred words with a rim of paper around them. They shrink until they fit in `most` lines. Returns the next free height. */
  const centre = (raw: string, top: number, size: number, { most = 1, sansOnly = false, ink = INK, rim = 7 } = {}) => {
    const { text, font } = dress(raw, sansOnly ? known.slice(1) : known);
    const width = 640;
    let lines = wrap(text, font, size, width);
    while (lines.length > most || lines.some((l) => font.widthOfTextAtSize(l, size) > width)) lines = wrap(text, font, (size *= 0.95), width);
    for (const mode of ["rim", "words"]) {
      lines.forEach((l, i) => {
        if (mode === "rim") page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Outline), setStrokingRgbColor(1, 1, 1), setLineWidth(rim), setLineJoin(LineJoinStyle.Round));
        const [x, y] = [(WIDTH - font.widthOfTextAtSize(l, size)) / 2, top - size * (0.8 + i * 1.12)];
        if (!("outline" in font)) page.drawText(l, { x, y, size, font, color: ink });
        else if (mode === "rim") page.pushOperators(...font.outline(l, x, y, size), stroke());
        else page.pushOperators(pushGraphicsState(), setFillingColor(ink), ...font.outline(l, x, y, size), fill(), popGraphicsState());
        if (mode === "rim") page.pushOperators(popGraphicsState());
      });
    }
    return top - size * (1.12 * lines.length);
  };

  let y = centre(copy.issuer.name, 482, 34, { most: 2, ink: PETROL }) - 16;
  y = centre("confirmed that", y, 13, { sansOnly: true, ink: SOFT }) - 10;
  y = centre(holder, y, 62, { ink: INK, rim: 10 }) - 14;
  y = centre("was awarded", y, 13, { sansOnly: true, ink: SOFT }) - 10;
  y = centre(copy.name, y, 34, { most: 2 }) - 12;
  if (copy.awardedDate) centre(`on ${day(copy.awardedDate)}`, y, 13, { sansOnly: true, ink: SOFT });

  // The code, drawn as squares so it prints sharply at any size.
  const code = encodeQR(copy.id, "raw", { ecc: "medium", border: 1 });
  const [left, bottom, side] = [52, 52, 84];
  const cell = side / code.length;
  code.forEach((row, r) => row.forEach((dark, c) => {
    // A hair larger than its place, or some screens show white lines between the squares.
    if (dark) page.drawRectangle({ x: left + c * cell, y: bottom + side - (r + 1) * cell, width: cell + 0.08, height: cell + 0.08, color: INK });
  }));
  const small = (text: string, x: number, height: number, size = 9.5, ink = SOFT) => page.drawText(text, { x, y: height, size, font: sans, color: ink });
  const textAt = left + side + 16;
  small("Scan or click for today’s answer.", textAt, 126, 11, INK);
  small("Don’t rely on the print: it can be edited, and the degree can be", textAt, 110);
  small("withdrawn later. The code must open this address:", textAt, 98);
  const address = copy.id.replace(/^https?:\/\//, "");
  const cut = address.lastIndexOf("/") + 1; // the site and the ID, each on its own line
  small(address.slice(0, cut), textAt, 82, 9.5, PETROL);
  small(address.slice(cut), textAt, 70, 9.5, PETROL);

  const right = 520;
  small("Signed copy attached.", right, 126, 11, INK);
  small(`Provenance signed it for the institution on ${day(copy.proof.created)}.`, right, 110);
  small("Drop this file on the site’s check page to see if it’s genuine.", right, 98);
  small("Tools that read Open Badges 3.0 can check it too.", right, 86);
  small("This page is not the original certificate.", right, 70);

  const link = pdf.context.obj({
    Type: "Annot", Subtype: "Link", Rect: [left, bottom, textAt + 310, bottom + side], Border: [0, 0, 0],
    Contents: PDFString.of("Open the check page"), A: { Type: "Action", S: "URI", URI: PDFString.of(copy.id) },
  });
  page.node.addAnnot(pdf.context.register(link));

  await pdf.attach(new TextEncoder().encode(JSON.stringify(copy, null, 2)), "signed copy.json", {
    mimeType: "application/json", description: "The signed Open Badges 3.0 file", afRelationship: AFRelationship.Data,
    creationDate: new Date(copy.proof.created), modificationDate: new Date(copy.proof.created),
  });
  return pdf.save();
}
