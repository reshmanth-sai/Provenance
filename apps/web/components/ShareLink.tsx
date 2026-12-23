"use client";

import { useState } from "react";
import { s } from "./register";

/** Opens the phone's share sheet, or copies the link where there isn't one. */
export default function ShareLink({ path, title, className = s.plain }: { path: string; title: string; className?: string }) {
  const [label, setLabel] = useState("Share");
  const share = async () => {
    const url = window.location.origin + path;
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) return await navigator.share({ title, url });
      await navigator.clipboard.writeText(url);
      setLabel("Link copied");
    } catch (e) {
      if ((e as Error).name === "AbortError") return; // closed the share sheet
      setLabel("Couldn’t copy");
    }
    setTimeout(() => setLabel("Share"), 2500);
  };
  return <button type="button" onClick={share} className={className} aria-label={label === "Share" ? `Share the link to ${title}` : undefined}><span aria-live="polite">{label}</span></button>;
}
