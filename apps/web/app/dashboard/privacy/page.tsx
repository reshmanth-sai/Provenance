"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Ask, Field, Notice, Page, Waiting, day, s, useLoad } from "../../../components/register";
import { useAuth } from "../../../context/AuthContext";
import { send } from "../../../lib/passkey";

interface Data { decisionEmails: boolean; names: number; recorded: number; companies: number; files: Array<{ id: string; title: string; uploadedAt: string }> }

function save(file: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export default function PrivacySettingsPage() {
  const { apiFetch } = useAuth();
  const { data, error, reload } = useLoad<Data>("/candidate/privacy", "candidate");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [erasing, setErasing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [password, setPassword] = useState("");
  const [refused, setRefused] = useState<string | null>(null);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ text: await action() });
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const everything = () => run(async () => {
    const all = await send(apiFetch, "GET", "/candidate/privacy/data");
    save(new Blob([JSON.stringify(all, null, 2)], { type: "application/json" }), "my Provenance data.json");
    return "Your data is downloading.";
  });
  const file = (f: Data["files"][number]) => run(async () => {
    const res = await apiFetch(`/candidate/privacy/files/${f.id}`);
    if (!res.ok) throw new Error("The file couldn’t be downloaded. Try again.");
    const blob = await res.blob();
    save(blob, `${f.title}.${blob.type.split("/")[1]}`); // pdf, jpeg, png or webp
    return `${f.title} is downloading.`;
  });
  const emails = (decisionEmails: boolean) => run(async () => {
    await send(apiFetch, "PUT", "/candidate/privacy", { decisionEmails });
    await reload();
    return decisionEmails ? "We’ll email you when an institution answers." : "We won’t email you when an institution answers.";
  });
  const leave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setRefused(null);
    try {
      await send(apiFetch, "POST", "/candidate/privacy/delete-account", { password });
      window.location.replace("/privacy#deleted"); // a full load, so nothing of the account stays in memory
    } catch (err) {
      setRefused((err as Error).message);
      setBusy(false);
    }
  };

  const lede = <>What we hold about you, and how to take it or delete it. <Link href="/privacy" className={s.link}>What we keep and why</Link></>;
  if (!data) return <Page title="Privacy" lede={lede} narrow><Waiting error={error} retry={reload} /></Page>;

  return (
    <Page title="Privacy" lede={lede} narrow>
      {message && <Notice tone={message.bad ? "bad" : "plain"}>{message.text}</Notice>}
      <section className={s.form}>
        <h2>Your data</h2>
        <p className={s.soft}>One file with everything we hold about you: account, public page, degrees, requests and sign-ins. Documents you uploaded download separately.</p>
        <button type="button" disabled={busy} onClick={everything} className={s.button} style={{ justifySelf: "start" }}>Download my data</button>
        {data.files.length > 0 && (
          <ul className={s.rows}>
            {data.files.map((f) => (
              <li key={f.id}>
                <div className={s.what}><strong>{f.title}</strong><p>Uploaded {day(f.uploadedAt)}</p></div>
                <button type="button" disabled={busy} onClick={() => file(f)} aria-label={`Download ${f.title}`} className={s.link}>Download</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={s.section}>
        <h2>Companies that checked you</h2>
        <p className={s.soft}>
          {data.companies === 0
            ? "No company keeps a note that it checked one of your degrees."
            : `${data.companies === 1 ? "1 company keeps" : `${data.companies} companies keep`} a note that it checked one of your degrees, so we can tell it if the degree is withdrawn. A note lasts a year after the last check.`}{" "}
          Checks made by opening your link aren’t counted, because we don’t keep a list of them.
        </p>
      </section>

      <section className={s.section}>
        <h2>Emails</h2>
        <label className={s.tick}>
          <input type="checkbox" checked={data.decisionEmails} disabled={busy} onChange={(e) => emails(e.target.checked)} aria-describedby="emails-hint" />
          <span>
            <b>Email me when an institution answers</b>
            <small id="emails-hint">When a degree is confirmed, issued, turned down or withdrawn. You still get emails about your password and account.</small>
          </span>
        </label>
      </section>

      <section className={s.section}>
        <h2>Your name on degrees</h2>
        <p className={s.soft}>
          {data.names === 0
            ? "We hold no name recorded by an institution. If one confirms or issues a degree later, it records your name again."
            : `Institutions recorded your name on ${data.names === 1 ? "1 degree" : `${data.names} degrees`}. To only hide it from check pages, change that on your `}
          {data.names > 0 && <><Link href="/dashboard/profile" className={s.link}>public page settings</Link>.</>}
        </p>
        {data.names > 0 && <button type="button" disabled={busy} onClick={() => setErasing(true)} className={s.danger} style={{ marginTop: 14 }}>Erase my name</button>}
      </section>

      <section className={s.section}>
        <h2>Delete your account</h2>
        <div className={s.form}>
          <p className={s.soft}>
            This deletes your account, public page, uploaded files and open requests.{" "}
            {data.recorded > 0 && `${data.recorded === 1 ? "1 degree stays" : `${data.recorded} degrees stay`} in an institution’s permanent record, without your name, and ${data.recorded === 1 ? "its check page keeps" : "their check pages keep"} working. `}
            You can’t undo this.
          </p>
          {leaving ? (
            <form onSubmit={leave} className={s.form}>
              {refused && <Notice tone="bad">{refused}</Notice>}
              <Field id="password" label="Your password"><input type="password" required autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
              <button type="submit" disabled={busy} className={s.danger}>{busy ? "Deleting…" : "Delete my account now"}</button>
              <button type="button" disabled={busy} onClick={() => { setLeaving(false); setPassword(""); setRefused(null); }} className={s.plain}>Cancel</button>
            </form>
          ) : <button type="button" disabled={busy} onClick={() => setLeaving(true)} className={s.danger} style={{ justifySelf: "start" }}>Delete my account</button>}
        </div>
      </section>

      {erasing && (
        <Ask title="Erase your name?" action="Erase my name" danger onClose={() => setErasing(false)}
          onConfirm={async () => { await send(apiFetch, "POST", "/candidate/privacy/erase-names"); await reload(); }}>
          Your degrees stay confirmed, but nobody can check here that they’re yours, and you can’t download certificates for them any more. Files you’ve already downloaded still have your name. You can’t undo this, and neither can we.
        </Ask>
      )}
    </Page>
  );
}
