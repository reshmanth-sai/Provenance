"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import RecoveryCodes from "../../components/RecoveryCodes";
import { Ask, Field, Notice, Page, Waiting, day, s } from "../../components/register";
import { useAuth } from "../../context/AuthContext";
import { homeFor } from "../../lib/home";
import { createPasskey, deviceName, send } from "../../lib/passkey";

interface SecurityData {
  passkeys: Array<{ id: string; name: string; createdAt: string; lastUsedAt: string | null }>;
  recoveryCodesLeft: number;
}

export default function SecurityPage() {
  const { user, isLoading, apiFetch } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<SecurityData | null>(null);
  const [name, setName] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<SecurityData["passkeys"][number] | "codes" | null>(null);

  const load = async () => setData(await send(apiFetch, "GET", "/auth/passkeys"));
  const run = async (action?: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await action?.();
      await load();
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(false);
    }
  };

  const userId = user?.id;
  useEffect(() => {
    if (isLoading) return;
    if (!user) router.replace("/login");
    else if (user.role === "candidate" || user.needsPasskey) router.replace(homeFor(user));
    else {
      setName(deviceName());
      run();
    }
    // Once per signed-in user: apiFetch is a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isLoading, router]);

  if (!data) return <Page title="Sign-in security" narrow><Waiting error={error} retry={() => run()} /></Page>;

  return (
    <Page title="Sign-in security" lede="A passkey is your fingerprint, face or device PIN. Nobody can sign in as you with a password alone." narrow>
      {error && <Notice tone="bad">{error.message}</Notice>}
      <section>
        <h2 style={{ marginBottom: 18 }}>Passkeys</h2>
        <ul className={s.rows}>
          {data.passkeys.map((p) => (
            <li key={p.id}>
              <div className={s.what}>
                <strong>{p.name}</strong>
                <p>Added {day(p.createdAt)}{p.lastUsedAt && `, last used ${day(p.lastUsedAt)}`}</p>
              </div>
              {data.passkeys.length > 1
                ? <button type="button" disabled={busy} onClick={() => setAsking(p)} aria-label={`Remove ${p.name}`} className={`${s.link} ${s.removal}`}>Remove</button>
                : <span className={s.soft}>Your only one</span>}
            </li>
          ))}
        </ul>
      </section>

      <section className={s.section}>
        <h2>Add another device</h2>
        <form onSubmit={(e) => { e.preventDefault(); run(() => createPasskey(apiFetch, name)); }} className={s.form}>
          <p className={s.soft}>With two, losing one doesn’t lock you out.</p>
          <Field id="name" label="Name for the new passkey"><input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <button type="submit" disabled={busy} className={s.button}>Add a passkey</button>
        </form>
      </section>

      <section className={s.section}>
        <h2>Recovery codes</h2>
        {codes ? <RecoveryCodes codes={codes} onDone={() => setCodes(null)} /> : (
          <>
            <p>{data.recoveryCodesLeft} unused {data.recoveryCodesLeft === 1 ? "code" : "codes"} left.{data.recoveryCodesLeft < 3 && " Create new ones soon."}</p>
            <button type="button" disabled={busy} onClick={() => setAsking("codes")} className={s.plain} style={{ marginTop: 14 }}>Create new codes</button>
          </>
        )}
      </section>

      {asking === "codes" && (
        <Ask title="Create new codes?" action="Create new codes" onClose={() => setAsking(null)}
          onConfirm={async () => { setCodes((await send(apiFetch, "POST", "/auth/passkeys/recovery-codes")).recoveryCodes); await load(); }}>
          Your old codes stop working straight away.
        </Ask>
      )}
      {asking && asking !== "codes" && (
        <Ask title={`Remove “${asking.name}”?`} action="Remove" danger onClose={() => setAsking(null)}
          onConfirm={async () => { await send(apiFetch, "DELETE", `/auth/passkeys/${encodeURIComponent(asking.id)}`); await load(); }}>
          That device can no longer sign in to this account.
        </Ask>
      )}
    </Page>
  );
}
