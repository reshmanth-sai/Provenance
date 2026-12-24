"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Seal from "../../../components/Seal";
import { Field, KINDS, Notice, Page, s } from "../../../components/register";
import { useAuth } from "../../../context/AuthContext";
import { send } from "../../../lib/passkey";

const EMPTY = { email: "", name: "", title: "", number: "" };

export default function DirectIssuePage() {
  const { user, isLoading, apiFetch } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState(EMPTY);
  const [kind, setKind] = useState("degree");
  const [issueDate, setIssueDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ credential: { id: string; credentialTitle: string }; chainEvent: { contentHash: string } } | null>(null);

  useEffect(() => {
    if (!isLoading && user?.role !== "issuer_staff") router.push("/login");
  }, [user, isLoading, router]);

  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });

  const issue = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      setDone(await send(apiFetch, "POST", "/issuer/credentials", {
        candidateEmail: form.email.trim(),
        holderName: form.name.trim(),
        credentialType: kind,
        credentialTitle: form.title.trim(),
        issueDate: issueDate || undefined,
        certificateNumber: form.number.trim() || undefined,
      }));
      window.scrollTo({ top: 0 });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || user?.role !== "issuer_staff") return null;

  if (done) {
    return (
      <Page title="It’s on your record." lede={`${done.credential.credentialTitle}, for ${form.name.trim()}. This is its seal.`} narrow>
        <div className={s.sealed}><Seal hash={done.chainEvent.contentHash} drawIn /></div>
        <div className={s.actions}>
          {/* The kind and date usually stay the same for a whole class, so they are kept. */}
          <button type="button" onClick={() => { setDone(null); setForm(EMPTY); }} className={s.button}>Issue another</button>
          <Link href={`/verify/${done.credential.id}`} className={s.plain}>See the check page</Link>
        </div>
      </Page>
    );
  }

  return (
    <Page title="Issue a degree" lede="For someone you already know has earned it. It goes straight onto your record as confirmed." narrow
      actions={<Link href="/issuer/issue/many" className={s.plain}>Issue from a file</Link>}>
      <form onSubmit={issue} className={s.form}>
        <Field id="candidateEmail" label="Graduate’s email" hint="If they have no confirmed account yet, we email them a link to claim it.">
          <input type="email" required autoComplete="off" value={form.email} onChange={set("email")} />
        </Field>
        <Field id="holderName" label="Graduate’s full name" hint="As it is on your records. It’s only shown publicly if they choose to show it.">
          <input required maxLength={200} autoComplete="off" value={form.name} onChange={set("name")} />
        </Field>
        <Field id="issueCredentialTitle" label="Title of the degree" hint="As printed, for example Bachelor of Science in Physics.">
          <input required maxLength={300} value={form.title} onChange={set("title")} />
        </Field>
        <div className={s.pair}>
          <Field id="issueCredentialType" label="Kind">
            <select value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </Field>
          <Field id="issueConferralDate" label="Date awarded" hint="Leave empty for today.">
            <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
          </Field>
        </div>
        <Field id="issueCertNumber" label="Certificate number (optional)"><input maxLength={100} autoComplete="off" value={form.number} onChange={set("number")} /></Field>
        {error && <Notice tone="bad">{error}</Notice>}
        <button type="submit" disabled={busy} className={s.button}>{busy ? "Recording…" : "Issue and record it"}</button>
        <p className={s.soft}>Check the spelling. An entry can be withdrawn, but never edited.</p>
      </form>
    </Page>
  );
}
