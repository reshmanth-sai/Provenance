"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { FACTS, factsIn, keepOnly, type Fact } from "../lib/facts";
import { send } from "../lib/passkey";
import { KINDS, Notice, issued, s } from "./register";

const LABELS: Record<Fact, string> = { name: "Your name", title: "What it’s called", kind: "What kind it is", year: "The year", date: "The full date" };
const words = (fact: Fact, value: unknown) =>
  fact === "date" ? issued(String(value)) : fact === "kind" ? (KINDS.find(([k]) => k === value)?.[1] ?? String(value)) : String(value);

/** Makes a link that carries only the ticked facts. The server signs all of them and never hears which were ticked. */
export default function ShareFacts({ id, title, institution, onClose }: { id: string; title: string; institution: string | null; onClose: () => void }) {
  const { apiFetch } = useAuth();
  const name = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [copy, setCopy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [keep, setKeep] = useState<ReadonlySet<string>>(new Set(["name", "title"]));
  const [state, setState] = useState<"copied" | "failed" | null>(null);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    // Fetched now, because a phone only allows copying straight after a tap.
    send(apiFetch, "GET", `/candidate/credentials/${id}/facts`).then((r) => setCopy(r.copy)).catch((e) => setError((e as Error).message));
    // apiFetch is a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const facts = copy ? factsIn(copy) : null;
  const link = copy ? `${window.location.origin}/verify/facts#${keepOnly(copy, keep)}` : "";
  const tick = (fact: Fact, on: boolean) => {
    const next = new Set(keep);
    if (on) next.add(fact); else next.delete(fact);
    if (fact === "date" && on) next.add("year"); // the date says it anyway
    setKeep(next);
    setState(null);
  };
  const share = async () => {
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) return await navigator.share({ title: "A degree on Provenance", url: link });
      await navigator.clipboard.writeText(link);
      setState("copied");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setState("failed"); // AbortError: closed the share sheet
    }
  };

  return (
    <dialog ref={dialog} className={s.dialog} aria-labelledby={`${name}-title`} aria-describedby={`${name}-text`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); share(); }}>
        <h2 id={`${name}-title`}>Share only some facts</h2>
        <p id={`${name}-text`}>For {title}. {institution} is always shown, because it is who confirmed it. Whoever opens the link can tell that facts were left out.</p>
        {error && <Notice tone="bad">{error}</Notice>}
        {!facts && !error && <p role="status">Getting your facts signed…</p>}
        {facts && (
          <fieldset className={s.ticks}>
            <legend className="sr-only">Facts to show</legend>
            {FACTS.filter((f) => facts.has(f)).map((f) => (
              <label key={f} className={s.tick}>
                <input type="checkbox" checked={keep.has(f)} disabled={f === "year" && keep.has("date")} onChange={(e) => tick(f, e.target.checked)} />
                <span><b>{LABELS[f]}</b><small>{words(f, facts.get(f)!.value)}</small></span>
              </label>
            ))}
          </fieldset>
        )}
        {facts && !keep.has("name") && <Notice>Without your name, the link doesn’t say whose degree this is.</Notice>}
        {facts && <p>Anyone who gets the link can open it and pass it on for 30 days, and you can’t take it back. We aren’t told which facts you picked.</p>}
        {state === "failed" && (
          <div className={s.field}>
            <label htmlFor={`${name}-link`}>It couldn’t be copied. Select this link instead.</label>
            <input id={`${name}-link`} readOnly value={link} onFocus={(e) => e.target.select()} />
          </div>
        )}
        <div className={s.actions}>
          <button type="button" onClick={() => dialog.current?.close()} className={s.plain}>Close</button>
          {facts && <a href={link} target="_blank" rel="noopener noreferrer" className={s.plain}>See what they’ll see<span className="sr-only"> (opens a new tab)</span></a>}
          <button type="submit" disabled={!facts} className={s.button}><span aria-live="polite">{state === "copied" ? "Link copied" : "Share link"}</span></button>
        </div>
      </form>
    </dialog>
  );
}
