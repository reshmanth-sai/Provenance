"use client";

import { useEffect, useRef } from "react";
import { POINTS, sealLines } from "../lib/seal";

const COS = Float32Array.from({ length: POINTS }, (_, i) => Math.cos((i / (POINTS - 1)) * Math.PI * 2 - Math.PI / 2));
const SIN = Float32Array.from({ length: POINTS }, (_, i) => Math.sin((i / (POINTS - 1)) * Math.PI * 2 - Math.PI / 2));

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.trim().slice(i, i + 2), 16));

/**
 * A seal drawn from a fingerprint. When the fingerprint changes, the lines move from wherever they
 * are to their new place, so fast typing never restarts the movement.
 * Colours come from --seal-1 to --seal-3, and --seal-bad-1 to --seal-bad-3 when `bad`.
 */
export default function Seal({ hash, bad = false, drawIn = false, delay = 0, className }: {
  hash: string | null;
  bad?: boolean;
  drawIn?: boolean;
  delay?: number;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef<{ now: Float32Array | null; tone: number; drawn: number; frame: number }>({
    now: null, tone: 0, drawn: drawIn ? 0 : 1, frame: 0,
  });

  useEffect(() => {
    const el = canvas.current;
    if (!el || !hash) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const s = live.current;
    const target = sealLines(hash);
    const tone = bad ? 1 : 0;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!s.now) { s.now = target.slice(); s.tone = tone; }
    if (still) { s.now.set(target); s.tone = tone; s.drawn = 1; }

    let colours: number[][] = [];
    const readColours = () => {
      const css = getComputedStyle(el);
      colours = ["--seal-1", "--seal-2", "--seal-3", "--seal-bad-1", "--seal-bad-2", "--seal-bad-3"]
        .map((name) => rgb(css.getPropertyValue(name)));
    };

    const paint = () => {
      const now = s.now!;
      const size = el.width;
      const mid = size / 2;
      const reach = mid * 0.985;
      const end = Math.max(2, Math.round(POINTS * s.drawn));
      ctx.clearRect(0, 0, size, size);
      ctx.beginPath();
      for (let start = 0; start < now.length; start += POINTS) {
        for (let p = 0; p < end; p++) {
          const r = now[start + p] * reach;
          if (p) ctx.lineTo(mid + r * COS[p], mid + r * SIN[p]);
          else ctx.moveTo(mid + r * COS[p], mid + r * SIN[p]);
        }
      }
      const ink = ctx.createLinearGradient(0, 0, size, size);
      for (let i = 0; i < 3; i++) {
        const c = colours[i].map((v, k) => Math.round(v + (colours[i + 3][k] - v) * s.tone));
        ink.addColorStop(i / 2, `rgb(${c.join(",")})`);
      }
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.55, el.clientWidth / 780) * devicePixelRatio;
      ctx.stroke();
    };

    let last = 0;
    const step = (t: number) => {
      const dt = last ? Math.min(t - last, 50) : 16;
      last = t;
      const pull = 1 - Math.exp(-dt / 110);
      const now = s.now!;
      let far = 0;
      for (let i = 0; i < now.length; i++) {
        const d = target[i] - now[i];
        now[i] += d * pull;
        if (d > far) far = d; else if (-d > far) far = -d;
      }
      s.tone += (tone - s.tone) * pull;
      s.drawn = Math.min(1, s.drawn + dt / 1500);
      const settled = far < 0.0006 && Math.abs(tone - s.tone) < 0.01 && s.drawn === 1;
      if (settled) { now.set(target); s.tone = tone; }
      paint();
      s.frame = settled ? 0 : requestAnimationFrame(step);
    };

    const fit = () => {
      const size = Math.round(el.clientWidth * Math.min(devicePixelRatio, 2));
      // Height, not width: an untouched canvas is 300 by 150, so a 300-wide seal would look already sized.
      if (size && el.height !== size) el.width = el.height = size;
      if (size) paint();
    };
    readColours();
    const resize = new ResizeObserver(fit);
    resize.observe(el);
    const theme = new MutationObserver(() => { readColours(); paint(); });
    theme.observe(document.documentElement, { attributeFilter: ["class"] });
    const wait = still ? 0 : window.setTimeout(() => { s.frame = requestAnimationFrame(step); }, delay);

    return () => {
      clearTimeout(wait);
      cancelAnimationFrame(s.frame);
      resize.disconnect();
      theme.disconnect();
    };
  }, [hash, bad, delay]);

  return <canvas ref={canvas} aria-hidden="true" className={className} style={{ display: "block", aspectRatio: "1" }} />;
}
