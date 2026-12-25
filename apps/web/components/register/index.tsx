"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth, type User } from "../../context/AuthContext";
import { send, type SendError } from "../../lib/passkey";
import Seal from "../Seal";
import s from "./register.module.css";

export { s };
export type Tone = "good" | "bad" | "wait" | "plain";

/** A moment, such as when something was recorded, in the reader's own time zone. */
export const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
/** A calendar date printed on a document. It is stored as midnight UTC, so it must be read as UTC. */
export const issued = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

/** Loads a page's data for one role, sending anyone else to sign in. */
export function useLoad<T>(path: string, role: User["role"]) {
  const { user, isLoading, apiFetch } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<SendError | null>(null);
  const latest = useRef(0);

  const reload = async () => {
    const run = ++latest.current;
    try {
      const next = await send(apiFetch, "GET", path);
      if (run !== latest.current) return;
      setData(next);
      setError(null);
    } catch (e) {
      if (run !== latest.current) return;
      // Not approved yet: the domain proof is the next step.
      if ((e as SendError).institutionStatus) router.replace("/issuer/domain");
      else setError(e as SendError);
    }
  };

  // Once per signed-in user and path: apiFetch is a new function on every render.
  useEffect(() => {
    if (isLoading) return;
    if (user?.role !== role) router.push("/login");
    else reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role, isLoading, path, role]);

  return { data, error, reload };
}

export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} | Provenance`; }, [title]);
}

export function Page({ title, lede, actions, narrow, children }: {
  title: string; lede?: React.ReactNode; actions?: React.ReactNode; narrow?: boolean; children: React.ReactNode;
}) {
  useTitle(title);
  return (
    <div className={`${s.page} ${narrow ? s.narrow : ""}`}>
      <header className={s.head}>
        <div>
          <h1>{title}</h1>
          {lede && <p className={s.lede}>{lede}</p>}
        </div>
        {actions && <div className={s.actions}>{actions}</div>}
      </header>
      {children}
    </div>
  );
}

/** What to show while there is no data: a quiet wait, or the failure and a way to retry. */
export function Waiting({ error, retry }: { error: Error | null; retry: () => void }) {
  if (!error) return <p role="status" className={s.soft}>Loading…</p>;
  return (
    <div role="alert" className={s.empty}>
      <h2>This didn’t load.</h2>
      <p>{error.message}</p>
      <button type="button" onClick={retry} className={s.plain}>Try again</button>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className={s.empty}><h2>{title}</h2>{children}</div>;
}

export function Notice({ tone = "plain", children }: { tone?: "plain" | "bad"; children: React.ReactNode }) {
  return <div role={tone === "bad" ? "alert" : "status"} data-tone={tone} className={s.notice}>{children}</div>;
}

export function Status({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={s.status} data-tone={tone}>{children}</span>;
}

const CREDENTIAL: Record<string, [Tone, string]> = {
  verified: ["good", "Confirmed"],
  revoked: ["bad", "Withdrawn"],
  pending: ["wait", "Waiting for an answer"],
  rejected: ["bad", "Not confirmed"],
  unverified: ["plain", "Not confirmed yet"],
};
export function CredentialStatus({ status }: { status: string }) {
  const [tone, label] = CREDENTIAL[status] ?? ["plain", status];
  return <Status tone={tone}>{label}</Status>;
}

/** The record's seal, or an empty ring where one will go once an institution confirms it. */
export function Mark({ hash, bad }: { hash: string | null; bad?: boolean }) {
  return hash
    ? <div className={s.mark}><Seal hash={hash} bad={bad} /></div>
    : <div className={`${s.mark} ${s.unsealed}`} aria-hidden="true" />;
}

export function Tabs<T extends string>({ label, options, value, onChange }: {
  label: string; options: ReadonlyArray<readonly [T, string]>; value: T; onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className={s.tabs}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

export function Field({ id, label, hint, children }: { id: string; label: string; hint?: React.ReactNode; children: React.ReactElement<Record<string, unknown>> }) {
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      {React.cloneElement(children, { id, name: id, ...(hint ? { "aria-describedby": `${id}-hint` } : {}) })}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

/** Something to paste elsewhere, with a button that copies it. Goes inside a <dl>. */
export function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // No clipboard access: the value is selectable on screen.
    }
  };
  return (
    <div className={s.field}>
      <dt>{label}</dt>
      <dd className={s.copy}>
        <code>{value}</code>
        <button type="button" onClick={copy} aria-label={`${copied ? "Copied" : "Copy"} ${label.toLowerCase()}`} className={s.link}>{copied ? "Copied" : "Copy"}</button>
      </dd>
    </div>
  );
}

export const KINDS = [["degree", "Degree or diploma"], ["certificate", "Certificate"], ["transcript", "Transcript"], ["license", "Professional licence"]] as const;

/** Asks before doing something that matters. With `reason`, the answer needs a few words too, starting from `suggest`. */
export function Ask({ title, children, action, danger, reason, suggest = "", hint, onConfirm, onClose }: {
  title: string; children: React.ReactNode; action: string; danger?: boolean; reason?: string; suggest?: string; hint?: string;
  onConfirm: (reason: string) => Promise<unknown>; onClose: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(suggest);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onConfirm(text.trim());
      dialog.current?.close(); // gives focus back, then calls onClose
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className={s.dialog} aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`}
      onClose={onClose} onCancel={(e) => busy && e.preventDefault()}>
      <form onSubmit={submit}>
        <h2 id={`${id}-title`}>{title}</h2>
        <p id={`${id}-text`}>{children}</p>
        {reason && (
          <div className={s.field}>
            <label htmlFor={`${id}-reason`}>{reason}</label>
            {/* The pattern refuses an answer made only of spaces. */}
            <input id={`${id}-reason`} name="reason" required pattern=".*\S.*" maxLength={1000} autoComplete="off" aria-describedby={hint && `${id}-hint`} value={text} onChange={(e) => setText(e.target.value)} />
            {hint && <small id={`${id}-hint`}>{hint}</small>}
          </div>
        )}
        {error && <Notice tone="bad">{error}</Notice>}
        <div className={s.actions}>
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className={s.plain}>Cancel</button>
          <button type="submit" disabled={busy} className={danger ? s.danger : s.button}>{busy ? "Working…" : action}</button>
        </div>
      </form>
    </dialog>
  );
}
