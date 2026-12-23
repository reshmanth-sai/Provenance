import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { POINTS, sealLines } from "./seal";

export const CARD = { width: 1200, height: 630 };
const HOUSE_SEAL = "4f1d8a63b27ce90518d4730fa6c2be917a05e3489b6cf21d50847ea3c9f61b2e";

const font = (file: string) => readFile(join(process.cwd(), "assets", file));

// shortcut: Latin letters only. For anything else next/og would send the text to Google to fetch a font,
// so callers show the general card instead. Add font files here to support more scripts.
export const drawable = (text: string) => /^[ -~\u00a0-\u024f\u2013-\u2026]+$/.test(text);

function sealImage(hash: string) {
  const lines = sealLines(hash);
  let d = "";
  for (let start = 0; start < lines.length; start += POINTS) {
    for (let p = 0; p < POINTS; p += 3) {
      const a = (p / (POINTS - 1)) * Math.PI * 2 - Math.PI / 2;
      const r = lines[start + p] * 246;
      d += `${p ? "L" : "M"}${(250 + r * Math.cos(a)).toFixed(1)} ${(250 + r * Math.sin(a)).toFixed(1)}`;
    }
    d += "Z";
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0F4456"/><stop offset=".5" stop-color="#2B8C8C"/><stop offset="1" stop-color="#A9812F"/></linearGradient></defs><path d="${d}" fill="none" stroke="url(#g)" stroke-width=".9"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** The picture shown when a link is shared. Apps keep it for days, so it must never state today's answer. */
export async function card(title: string, text: string, hash = HOUSE_SEAL, action = "Open the link for today’s answer.") {
  const [caslon, sans] = await Promise.all([font("LibreCaslonDisplay-Regular.ttf"), font("InstrumentSans-Medium.ttf")]);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", padding: 20, background: "#FCFDFC", color: "#10181C", fontFamily: "Sans", fontSize: 30 }}>
        <div style={{ flex: 1, display: "flex", border: "3px solid #0F4456", padding: 6 }}>
          <div style={{ flex: 1, display: "flex", alignItems: "center", border: "1px solid #0F4456", padding: "0 28px 0 48px" }}>
            <div style={{ flex: 1, height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "40px 24px 40px 0" }}>
              <div style={{ fontFamily: "Caslon", fontSize: 40 }}>Provenance</div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "block", fontFamily: "Caslon", fontSize: title.length > 44 ? 58 : title.length > 26 ? 70 : 88, lineHeight: 1.04, letterSpacing: "-0.015em", lineClamp: 3 }}>{title}</div>
                <div style={{ display: "block", marginTop: 22, color: "#46535A", lineHeight: 1.35, lineClamp: 3 }}>{text}</div>
              </div>
              <div style={{ color: "#0F4456" }}>{action}</div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={sealImage(hash)} width={470} height={470} alt="" />
          </div>
        </div>
      </div>
    ),
    { ...CARD, fonts: [{ name: "Caslon", data: caslon }, { name: "Sans", data: sans }] }
  );
}

/** Public data from the API, for a card. Null means show the general card instead. */
export async function lookUp(path: string) {
  // All cards share this server's address, so the API's per-address limit applies to them together; the cache softens that.
  const api = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
  try {
    const res = await fetch(`${api.replace(/\/+$/, "")}${path}`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(4000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
