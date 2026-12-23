/** SHA-256 as hex. shortcut: needs https or localhost (browsers hide WebCrypto elsewhere). */
export async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const POINTS = 540;
const STRANDS = 10;
// Each ring: distance from the centre, and how far its lines may swing.
const RINGS = [[0.85, 1], [0.62, 1.55], [0.4, 1.7], [0.2, 1.1]] as const;

/**
 * Turns a fingerprint into engraved lines, like the rosettes on banknotes. Eight bytes shape each
 * ring, so any change to the fingerprint redraws all four. Returns the distance from the centre
 * for every point of every line, between 0 and 1.
 */
export function sealLines(hash: string): Float32Array {
  const byte = (i: number) => parseInt(hash.slice(i * 2, i * 2 + 2), 16);
  const out = new Float32Array(RINGS.length * STRANDS * POINTS);
  let n = 0;
  RINGS.forEach(([radius, swing], ring) => {
    const b = (i: number) => byte(ring * 8 + i);
    const lobes = 4 + (b(0) % 17);
    const beat = 2 + (b(1) % 9);
    const depth = (0.03 + 0.045 * (b(2) / 255)) * swing;
    const mix = 0.25 + 0.6 * (b(3) / 255);
    const turn = (b(4) / 255) * Math.PI * 2;
    const beatTurn = (b(5) / 255) * Math.PI * 2;
    const drift = (b(6) % 3) - 1;
    const shift = (b(7) / 255 - 0.5) * 0.03;
    for (let s = 0; s < STRANDS; s++) {
      const phase = (s / STRANDS) * Math.PI * 2;
      for (let p = 0; p < POINTS; p++) {
        const a = (p / (POINTS - 1)) * Math.PI * 2;
        out[n++] = Math.min(1, radius + shift +
          depth * Math.sin(lobes * a + turn + phase) * (1 + mix * Math.cos(beat * a + beatTurn + drift * phase)));
      }
    }
  });
  return out;
}
