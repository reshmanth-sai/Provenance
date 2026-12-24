/**
 * Draws the README's pictures, including the seal of the README itself.
 *   npm run seal          draw them again after an edit
 *   npm run seal:check    does the README still match its seal?
 */
import { readFileSync, writeFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { POINTS, sealLines, sha256 } from "../apps/web/lib/seal";

const at = (path: string) => new URL(`../${path}`, import.meta.url);
const font = (name: string) => fontkit.create(readFileSync(at(`apps/web/public/fonts/${name}.ttf`)));
const caslon = font("caslon");
const sans = font("sans");

// The same values as apps/web/app/globals.css.
const THEMES = {
  light: { paper: "#FCFDFC", ink: "#10181C", soft: "#46535A", petrol: "#0F4456", foil: "#0F4456", bad: "#B3301D",
    seal: ["#0F4456", "#2B8C8C", "#A9812F"], sealBad: ["#8E1F14", "#D2422B", "#C2602A"] },
  dark: { paper: "#0C2732", ink: "#F3F6F2", soft: "#B0C5C9", petrol: "#A5DDD9", foil: "#C9A85F", bad: "#FF9580",
    seal: ["#6FBDC2", "#D3EEE8", "#E2BE70"], sealBad: ["#F0705A", "#FF9A85", "#F2AE6C"] },
};
type Theme = (typeof THEMES)["light"];
type Degree = { name: string; degree: string; year: string };

// The homepage's example, fingerprinted the way ForgeStory.tsx does it.
const RECORD: Degree = { name: "Jordan Lee", degree: "Bachelor of Science", year: "2024" };
const fingerprint = (d: Degree) => sha256(JSON.stringify(["Westmere University", d.name, d.degree, d.year]));

const f = (n: number) => String(Math.round(n * 100) / 100);

/** Text as shapes, because pictures on GitHub can't load fonts. */
function text(face: typeof sans, words: string, x: number, y: number, size: number, fill: string, options: { align?: "middle" | "start"; rim?: string; extra?: string } = {}) {
  const { align = "middle", rim, extra = "" } = options;
  const run = face.layout(words);
  const k = size / face.unitsPerEm;
  const width = run.positions.reduce((sum: number, p: { xAdvance: number }) => sum + p.xAdvance, 0) * k;
  let pen = align === "middle" ? x - width / 2 : x;
  let d = "";
  run.glyphs.forEach((glyph: any, i: number) => {
    for (const { command, args } of glyph.path.commands) {
      d += { moveTo: "M", lineTo: "L", quadraticCurveTo: "Q", bezierCurveTo: "C", closePath: "Z" }[command as "moveTo"];
      d += args.map((v: number, n: number) => f(n % 2 ? y - v * k : pen + v * k)).join(" ");
    }
    pen += run.positions[i].xAdvance * k;
  });
  // The rim of paper keeps letters readable on top of the engraving, as on the homepage.
  const edge = rim ? ` stroke="${rim}" stroke-width="${f(Math.max(7, size * 0.1))}" stroke-linejoin="round" paint-order="stroke"` : "";
  return { width, svg: `<path d="${d}" fill="${fill}"${edge}${extra}/>` };
}

/** The app's own lines, on a grid ten times finer than the picture. Every second point is enough at this size. */
function sealPath(hash: string, radius: number) {
  const lines = sealLines(hash);
  let d = "";
  for (let start = 0; start < lines.length; start += POINTS) {
    let [px, py] = [0, 0];
    for (let p = 0; p < POINTS; p += 2) {
      const a = (p / (POINTS - 1)) * Math.PI * 2 - Math.PI / 2;
      const r = lines[start + p] * radius * 10;
      const [x, y] = [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))];
      d += p ? `l${x - px} ${y - py}` : `M${x} ${y}`;
      [px, py] = [x, y];
    }
    d += "z";
  }
  return d;
}

const gradient = (id: string, colours: string[], change: (from: string, i: number) => string = () => "") =>
  `<linearGradient id="${id}">${colours.map((c, i) => `<stop offset="${i / 2}" stop-color="${c}">${change(c, i)}</stop>`).join("")}</linearGradient>`
    .replace("<linearGradient", '<linearGradient x2="1" y2="1"');

const seal = (hash: string, cx: number, cy: number, radius: number, paint: string, inside = "") =>
  `<g transform="translate(${cx} ${cy}) scale(.1)"><path d="${sealPath(hash, radius)}" fill="none" stroke="url(#${paint})" stroke-width="${f(Math.max(6.5, radius / 38))}">${inside}</path></g>`;

/** The braided border of the certificate on the homepage. */
function border(x: number, y: number, w: number, h: number, colour: string) {
  const strand = (length: number, turn: number, swing: number) => {
    const n = Math.round(length / 12);
    const step = length / n;
    let d = `M0 0Q${f(step / 2)} ${swing * turn} ${f(step)} 0`;
    for (let i = 2; i <= n; i++) d += `T${f(step * i)} 0`;
    return d;
  };
  const braid = (length: number) => [1, -1].flatMap((turn) => [11, 6].map((swing) => strand(length, turn, swing))).join("");
  const side = (tx: number, ty: number, length: number, turn = 0) =>
    `<path transform="translate(${tx} ${ty}) rotate(${turn})" d="${braid(length)}"/>`;
  return `<g fill="none" stroke="${colour}" stroke-width=".8">
<rect x="${x}" y="${y}" width="${w}" height="${h}"/><rect x="${x + 15}" y="${y + 15}" width="${w - 30}" height="${h - 30}"/>
${side(x + 1, y + 7.5, w - 2)}${side(x + 1, y + h - 7.5, w - 2)}${side(x + 7.5, y + 15, h - 30, 90)}${side(x + w - 7.5, y + 15, h - 30, 90)}</g>`;
}

const page = (w: number, h: number, title: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img"><title>${title}</title>\n${body}\n</svg>\n`;

// The banner's 12 second loop: matches, one digit changes, no longer matches, put back.
const LOOP = 12;
const [EDIT, SWAPPED, UNDO, DONE] = [3.6, 4.7, 8.6, 9.7].map((s) => f(s / LOOP));
const loop = (attribute: string, before: string, after: string, times = [EDIT, SWAPPED, UNDO, DONE]) =>
  `<animate attributeName="${attribute}" dur="${LOOP}s" repeatCount="indefinite" values="${[before, before, after, after, before, before].join(";")}" keyTimes="0;${times.join(";")};1" calcMode="spline" keySplines="0 0 1 1;.22 1 .36 1;0 0 1 1;.22 1 .36 1;0 0 1 1"/>`;
const QUICK = [3.6, 3.65, 8.6, 8.65].map((s) => f(s / LOOP));

async function banner(t: Theme, moving: boolean) {
  const [W, H] = [1200, 720];
  const mid = W / 2;
  const forged = { ...RECORD, year: "2023" };
  const [real, fake] = [await fingerprint(RECORD), await fingerprint(forged)];
  const rim = t.paper;
  const shown = (from: string, to: string) => (moving ? loop("opacity", from, to, QUICK) : "");
  const fade = (svg: string, from: string, to: string) => `<g opacity="${from}">${svg}${shown(from, to)}</g>`;

  const year = text(caslon, "202", 0, 0, 44, t.ink, { align: "start" });
  const digits = ["4", "3"].map((d) => text(caslon, d, 0, 0, 44, t.ink, { align: "start" }).width);
  const lead = text(sans, "in", 0, 0, 21, t.ink, { align: "start" }).width + 12;
  const left = mid - (lead + year.width + digits[0]) / 2;
  const digitX = left + lead + year.width;
  const yearY = 505;

  return page(W, H, "A degree from Westmere University for Jordan Lee, Bachelor of Science, 2024, on top of its seal. One digit of the year changes to 2023, and the seal changes shape and turns red.", `
<defs>${gradient("s", t.seal, (c, i) => (moving ? loop("stop-color", c, t.sealBad[i]) : ""))}</defs>
<rect width="${W}" height="${H}" fill="${t.paper}"/>
${border(12, 12, W - 24, H - 24, t.foil)}
${seal(real, mid, 338, 292, "s", moving ? loop("d", sealPath(real, 292), sealPath(fake, 292)) : "")}
${text(sans, "Westmere University certifies that", mid, 170, 21, t.ink, { rim }).svg}
${text(caslon, RECORD.name, mid, 308, 142, t.ink, { rim }).svg}
${text(sans, "earned the degree of", mid, 372, 21, t.ink, { rim }).svg}
${text(caslon, RECORD.degree, mid, 442, 62, t.ink, { rim }).svg}
${text(sans, "in", left, yearY, 21, t.ink, { align: "start", rim }).svg}
${text(caslon, "202", left + lead, yearY, 44, t.ink, { align: "start", rim }).svg}
${fade(text(caslon, "4", digitX, yearY, 44, t.ink, { align: "start", rim }).svg, "1", "0")}
${moving ? fade(text(caslon, "3", digitX, yearY, 44, t.bad, { align: "start", rim }).svg, "0", "1") : ""}
${moving ? `<rect x="${f(digitX + digits[0] + 4)}" y="${yearY - 37}" width="2.5" height="44" fill="${t.ink}" opacity="0"><animate attributeName="opacity" dur="${LOOP}s" repeatCount="indefinite" calcMode="discrete" values="0;1;0;1;0;1;0;1;0" keyTimes="0;${[2.4, 2.9, 3.3, 4.6, 7.6, 8.1, 9.4].slice(0, 7).map((s) => f(s / LOOP)).join(";")};1"/></rect>` : ""}
${fade(text(sans, "This matches the record.", mid, 667, 23, t.petrol, { rim }).svg, "1", "0")}
${moving ? fade(text(sans, "This no longer matches.", mid, 667, 23, t.bad, { rim }).svg, "0", "1") : ""}`);
}

async function ownSeal(t: Theme, hash: string) {
  const [W, H] = [1200, 460];
  const rows = [0, 16, 32, 48].map((i) => hash.slice(i, i + 16).match(/.{4}/g)!);
  return page(W, H, `The seal of this README, drawn from its fingerprint: ${hash}`, `
<defs>${gradient("s", t.seal)}</defs>
<rect width="${W}" height="${H}" fill="${t.paper}"/>
${border(12, 12, W - 24, H - 24, t.foil)}
${seal(hash, 270, 230, 172, "s")}
${text(caslon, "The seal of this page", 520, 150, 60, t.ink, { align: "start" }).svg}
${text(sans, "Drawn from every word of the README. Its fingerprint:", 522, 196, 22, t.soft, { align: "start" }).svg}
${rows.map((row, y) => row.map((part, x) => text(sans, part, 522 + x * 112, 262 + y * 42, 30, t.petrol, { align: "start" }).svg).join("")).join("\n")}`);
}

/** Two degrees that read the same. In one, the "a" is the Cyrillic letter, drawn with the same shape. */
async function pair(t: Theme) {
  const [W, H] = [1200, 640];
  const certificate = async (left: number, number: string, d: Degree) => {
    const mid = left + 290;
    return `${border(left + 6, 12, 568, 556, t.foil)}
${seal(await fingerprint(d), mid, 290, 226, "s")}
${text(sans, "Westmere University certifies that", mid, 180, 19, t.ink, { rim: t.paper }).svg}
${text(caslon, RECORD.name, mid, 272, 88, t.ink, { rim: t.paper }).svg}
${text(sans, "earned the degree of", mid, 322, 19, t.ink, { rim: t.paper }).svg}
${text(caslon, d.degree, mid, 376, 46, t.ink, { rim: t.paper }).svg}
${text(caslon, `in ${d.year}`, mid, 426, 34, t.ink, { rim: t.paper }).svg}
${text(sans, number, mid, 614, 25, t.soft).svg}`;
  };
  return page(W, H, "Two degrees for Jordan Lee, Bachelor of Science, 2024. Every word looks the same. The seals behind the words are different.", `
<defs>${gradient("s", t.seal)}</defs>
<rect width="${W}" height="${H}" fill="${t.paper}"/>
${await certificate(5, "Left", { ...RECORD, name: "Jord\u0430n Lee" })}
${await certificate(615, "Right", RECORD)}`);
}

async function main() {
  // Windows checkouts may change line endings, which nobody can see.
  const readme = readFileSync(at("README.md"), "utf8").replace(/\r\n/g, "\n");
  const hash = await sha256(readme);
  const check = process.argv.includes("--check");
  const stale: string[] = [];
  for (const [name, theme] of Object.entries(THEMES)) {
    const pictures = {
      [`banner-${name}`]: await banner(theme, true),
      [`banner-still-${name}`]: await banner(theme, false),
      [`seal-${name}`]: await ownSeal(theme, hash),
      [`pair-${name}`]: await pair(theme),
    };
    for (const [file, svg] of Object.entries(pictures)) {
      const path = at(`docs/readme/${file}.svg`);
      if (!check) writeFileSync(path, svg);
      else if (readFileSync(path, "utf8").replace(/\r\n/g, "\n") !== svg) stale.push(file);
    }
  }
  if (!check) console.log(`Sealed.\n${hash}`);
  else if (!stale.length) console.log(`This matches its seal.\n${hash}`);
  else {
    console.error(`This no longer matches.\nThe README, or a picture in docs/readme, changed after it was sealed: ${stale.join(", ")}\nIf you meant to change it, run: npm run seal`);
    process.exitCode = 1;
  }
}

main();
