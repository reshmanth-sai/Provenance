"use client";

import React, { useState } from "react";
import Link from "next/link";
import Alerts from "./Alerts";
import { Ask, CopyRow, Field, Notice, Page, Waiting, day, s, useLoad } from "../../components/register";
import { useAuth } from "../../context/AuthContext";
import { send } from "../../lib/passkey";

interface Key { id: string; name: string; ending: string; createdAt: string; lastUsedAt: string | null }

export default function KeysPage() {
  const { user, apiFetch, refreshSession } = useAuth();
  const { data, error, reload } = useLoad<{ keys: Key[] }>("/keys", "candidate");
  const [name, setName] = useState("");
  const [made, setMade] = useState<{ key: Key; secret: string } | null>(null);
  const [removing, setRemoving] = useState<Key | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The menu and the page after signing in depend on having a key.
  const changed = (had: boolean, has: boolean) => Promise.all([reload(), had !== has && refreshSession()]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFailed(null);
    try {
      setMade(await send(apiFetch, "POST", "/keys", { name: name.trim() }));
      setName("");
      await changed(data!.keys.length > 0, true);
    } catch (err) {
      setFailed((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <Page title="Keys" narrow><Waiting error={error} retry={reload} /></Page>;

  return (
    <Page title="Keys" narrow lede={<>A key lets your own software check degrees. <Link href="/employers" className={s.link}>See how to use one</Link></>}>
      {made && (
        <section className={s.form} style={{ marginBottom: 44 }}>
          <Notice><b>Copy your new key now</b>We keep only a fingerprint of it, so we can’t show it again.</Notice>
          <dl><CopyRow label={`Key for ${made.key.name}`} value={made.secret} /></dl>
          <button type="button" onClick={() => setMade(null)} className={s.plain}>I’ve saved it</button>
        </section>
      )}
      {data.keys.length > 0 && (
        <ul className={s.rows}>
          {data.keys.map((k) => (
            <li key={k.id}>
              <div className={s.what}>
                <strong>{k.name}</strong>
                <p>Ends in {k.ending}. Created {day(k.createdAt)}, {k.lastUsedAt ? `last used ${day(k.lastUsedAt)}` : "not used yet"}</p>
              </div>
              <button type="button" onClick={() => setRemoving(k)} aria-label={`Remove ${k.name}, ending in ${k.ending}`} className={`${s.link} ${s.removal}`}>Remove</button>
            </li>
          ))}
        </ul>
      )}

      <section className={s.section}>
        <h2>{data.keys.length > 0 ? "Create another key" : "Create your first key"}</h2>
        <form onSubmit={create} className={s.form}>
          {failed && <Notice tone="bad">{failed}</Notice>}
          <Field id="keyName" label="What will use it?" hint="For example, “Hiring system”. With one key for each, you can remove one without stopping the others.">
            <input required pattern=".*\S.*" maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <button type="submit" disabled={busy || !user?.emailVerified} className={s.button}>{busy ? "Creating…" : "Create key"}</button>
        </form>
      </section>

      {data.keys.length > 0 && <Alerts />}

      {removing && (
        <Ask title={`Remove “${removing.name}”?`} action="Remove" danger onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await send(apiFetch, "DELETE", `/keys/${encodeURIComponent(removing.id)}`);
            if (made?.key.id === removing.id) setMade(null);
            await changed(true, data.keys.length > 1);
          }}>
          Software that uses this key can’t check degrees any more, starting now. You can’t undo this.
        </Ask>
      )}
    </Page>
  );
}
