"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Ask, CopyRow, Field, Notice, Status, Waiting, day, s, useLoad } from "../../components/register";
import { useAuth } from "../../context/AuthContext";
import { send } from "../../lib/passkey";

interface Alert { id: string; title: string; checkPage: string; withdrawnAt: string; deliveredAt: string | null; nextTryAt: string | null; problem: string | null }
interface Data { url: string | null; watching: number; recent: Alert[] }

function State({ deliveredAt, nextTryAt, problem }: Alert) {
  if (deliveredAt) return <Status tone="good">Delivered</Status>;
  if (nextTryAt) return <Status tone="wait">{problem ? "Trying again" : "Sending"}</Status>;
  return <Status tone="bad">Not delivered</Status>;
}

/** The address of the account's software that hears about withdrawals. */
export default function Alerts() {
  const { apiFetch } = useAuth();
  const { data, error, reload } = useLoad<Data>("/alerts", "candidate");
  const [url, setUrl] = useState<string | null>(null); // null until the field is touched, or while it isn't open
  const [editing, setEditing] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      setSecret((await send(apiFetch, "PUT", "/alerts", { url: (url ?? data!.url ?? "").trim() })).secret);
      setEditing(false);
      setUrl(null);
      await reload();
    });
  };
  const test = () => run(async () => {
    const { problem } = await send(apiFetch, "POST", "/alerts/test");
    setMessage(problem ? { text: `The test didn’t arrive. ${problem}.`, bad: true } : { text: "The test arrived. Your server accepted it." });
  });

  return (
    <section className={s.section}>
      <h2>Withdrawal alerts</h2>
      {!data ? <Waiting error={error} retry={reload} /> : (
        <div className={s.form}>
          <p className={s.soft}>
            {data.url
              ? `We send a message to this address when a confirmed degree you checked is withdrawn. ${data.watching === 0 ? "None are covered yet: check them again with your key" : data.watching === 1 ? "1 degree is covered" : `${data.watching} degrees are covered`}, each for a year after its last check.`
              : "Give us an address on your server, and we’ll send it a message when a confirmed degree you checked is withdrawn. To do that, we keep a list of the degrees you check from then on."}{" "}
            <Link href="/employers#alerts" className={s.link}>What the message looks like</Link>
          </p>
          {message && <Notice tone={message.bad ? "bad" : "plain"}>{message.text}</Notice>}
          {secret && (
            <>
              <Notice><b>Copy the signing secret now</b>Your software uses it to tell our messages from fake ones. We won’t show it again.</Notice>
              <dl><CopyRow label="Signing secret" value={secret} /></dl>
              <button type="button" onClick={() => setSecret(null)} className={s.plain}>I’ve saved it</button>
            </>
          )}
          {data.url && !editing ? (
            <>
              <dl><div className={s.field}><dt>Address</dt><dd style={{ overflowWrap: "anywhere" }}><strong>{data.url}</strong></dd></div></dl>
              <div className={s.actions}>
                <button type="button" disabled={busy} onClick={test} className={s.plain}>{busy ? "Sending…" : "Send a test"}</button>
                <button type="button" disabled={busy} onClick={() => setEditing(true)} className={s.link}>Change address or secret</button>
                <button type="button" disabled={busy} onClick={() => setStopping(true)} className={`${s.link} ${s.removal}`}>Turn off</button>
              </div>
            </>
          ) : (
            <form onSubmit={save} className={s.form}>
              <Field id="alertUrl" label="Address on your server" hint={data.url ? "Saving makes a new signing secret, and the old one stops working. Your list of degrees stays." : "It must start with https:// and be reachable from the internet."}>
                <input type="url" required maxLength={500} autoComplete="off" placeholder="https://" value={url ?? data.url ?? ""} onChange={(e) => setUrl(e.target.value)} />
              </Field>
              <button type="submit" disabled={busy} className={s.button}>{busy ? "Saving…" : data.url ? "Save and make a new secret" : "Turn on alerts"}</button>
              {data.url && <button type="button" disabled={busy} onClick={() => { setEditing(false); setUrl(null); }} className={s.plain}>Cancel</button>}
            </form>
          )}
        </div>
      )}
      {data && data.recent.length > 0 && (
        <>
          <h3 style={{ margin: "36px 0 14px" }}>Latest alerts</h3>
          <ul className={s.rows}>
            {data.recent.map((a) => (
              <li key={a.id}>
                <div className={s.what}>
                  <strong><a href={a.checkPage}>{a.title}</a></strong>
                  <p>Withdrawn {day(a.withdrawnAt)}{!a.deliveredAt && a.problem && `. ${a.problem}`}</p>
                </div>
                <State {...a} />
              </li>
            ))}
          </ul>
        </>
      )}
      {stopping && (
        <Ask title="Turn off alerts?" action="Turn off" danger onClose={() => setStopping(false)}
          onConfirm={async () => { await send(apiFetch, "DELETE", "/alerts"); setSecret(null); setMessage(null); await reload(); }}>
          We’ll delete the address and the list of degrees you’ve checked. If you turn alerts on again, you’ll need to check those degrees again.
        </Ask>
      )}
    </section>
  );
}
