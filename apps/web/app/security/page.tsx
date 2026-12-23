"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, KeyRound } from "lucide-react";
import { buttonClass, inputClass } from "../../components/AuthCard";
import RecoveryCodes from "../../components/RecoveryCodes";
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
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action?: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await action?.();
      setData(await send(apiFetch, "GET", "/auth/passkeys"));
    } catch (err) {
      setError((err as Error).message);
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

  const card = "p-6 bg-surface-card rounded-2xl border border-gray-200 shadow-sm space-y-4";
  return (
    <div className="max-w-xl mx-auto space-y-6 py-4">
      <h1 className="text-2xl font-extrabold text-primary">Sign-in security</h1>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-700">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-500" />
          <span>{error}</span>
        </div>
      )}

      {data && (
        <>
          <section className={card} aria-labelledby="passkeys">
            <h2 id="passkeys" className="text-base font-bold text-primary">Passkeys</h2>
            <ul className="divide-y divide-gray-100">
              {data.passkeys.map((p) => (
                <li key={p.id} className="py-3 flex items-center gap-3">
                  <KeyRound className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-primary truncate">{p.name}</p>
                    <p className="text-xs text-gray-500">
                      Added {new Date(p.createdAt).toLocaleDateString()}
                      {p.lastUsedAt && `, last used ${new Date(p.lastUsedAt).toLocaleDateString()}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy || data.passkeys.length === 1}
                    onClick={() => confirm(`Remove the passkey "${p.name}"?`) && run(() => send(apiFetch, "DELETE", `/auth/passkeys/${encodeURIComponent(p.id)}`))}
                    aria-label={`Remove ${p.name}`}
                    className="min-h-11 px-3 text-xs font-semibold text-rose-700 disabled:opacity-40"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <form onSubmit={(e) => { e.preventDefault(); run(() => createPasskey(apiFetch, name)); }} className="space-y-3 pt-2 border-t border-gray-100">
              <p className="text-xs text-gray-600">Add a second device so that losing one does not lock you out.</p>
              <label htmlFor="name" className="block text-xs font-semibold text-gray-700">Name for the new passkey</label>
              <input id="name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
              <button type="submit" disabled={busy} className={buttonClass}>Add a passkey</button>
            </form>
          </section>

          <section className={card} aria-labelledby="codes">
            <h2 id="codes" className="text-base font-bold text-primary">Recovery codes</h2>
            {codes ? (
              <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />
            ) : (
              <>
                <p className={`text-xs ${data.recoveryCodesLeft < 3 ? "text-amber-700 font-semibold" : "text-gray-600"}`}>
                  {data.recoveryCodesLeft} unused {data.recoveryCodesLeft === 1 ? "code" : "codes"} left.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => confirm("Create new codes? Your old codes will stop working.") && run(async () => setCodes((await send(apiFetch, "POST", "/auth/passkeys/recovery-codes")).recoveryCodes))}
                  className="min-h-11 text-sm font-semibold text-accent underline"
                >
                  Create new codes
                </button>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
