"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AuthCard, { buttonClass, inputClass } from "../../components/AuthCard";
import RecoveryCodes from "../../components/RecoveryCodes";
import { useAuth } from "../../context/AuthContext";
import { homeFor } from "../../lib/home";
import { checkPasskey, createPasskey, deviceName, send } from "../../lib/passkey";

/** Second step of signing in for staff and administrators. */
export default function PasskeyPage() {
  const { user, isLoading, apiFetch, refreshSession, logout } = useAuth();
  const router = useRouter();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [useCode, setUseCode] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recovered, setRecovered] = useState(false);

  useEffect(() => {
    if (isLoading || busy || codes) return;
    if (!user) router.replace("/login");
    else if (!user.needsPasskey) router.replace(recovered ? "/security" : homeFor(user)); // after recovery, add a new passkey
  }, [user, isLoading, busy, codes, recovered, router]);

  const run = (action: () => Promise<void>) => async () => {
    setError(null);
    setBusy(true);
    try {
      await action();
      await refreshSession();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setup = run(async () => {
    const { recoveryCodes } = await createPasskey(apiFetch, deviceName());
    if (recoveryCodes) setCodes(recoveryCodes);
  });
  const check = run(() => checkPasskey(apiFetch));
  const recover = run(async () => {
    await send(apiFetch, "POST", "/auth/passkeys/recover", { code });
    setRecovered(true);
  });

  if (codes) {
    return (
      <AuthCard title="Your passkey is ready" description="One more thing, in case you ever lose it.">
        <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />
      </AuthCard>
    );
  }
  if (!user?.needsPasskey) return null;

  const signOut = (
    <button type="button" onClick={() => logout()} className="w-full min-h-11 text-xs font-semibold text-gray-500 underline">
      Sign out
    </button>
  );

  if (user.needsPasskey === "setup") {
    return (
      <AuthCard
        title="Set up a passkey"
        description="Accounts that can issue or approve credentials need more than a password."
        error={error}
      >
        <div className="space-y-4">
          <p className="text-xs text-gray-600">
            A passkey uses your fingerprint, face or device PIN. It cannot be typed into a fake website, so it cannot be stolen that way.
          </p>
          {!user.emailVerified && (
            <p className="text-xs text-amber-700">Confirm your email address first, using the link we sent you. Then reload this page.</p>
          )}
          <button type="button" onClick={setup} disabled={busy || !user.emailVerified} className={buttonClass}>
            {busy ? "Waiting for your device…" : "Create passkey"}
          </button>
          {signOut}
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Confirm it is you" description={`Signing in as ${user.email}`} error={error}>
      <div className="space-y-4">
        {useCode ? (
          <form onSubmit={(e) => { e.preventDefault(); recover(); }} className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="code" className="text-xs font-semibold text-gray-700">Recovery Code</label>
              <input id="code" required autoComplete="off" autoCapitalize="none" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} className={inputClass} />
            </div>
            <button type="submit" disabled={busy} className={buttonClass}>{busy ? "Checking…" : "Use this code"}</button>
          </form>
        ) : (
          <button type="button" onClick={check} disabled={busy} className={buttonClass}>
            {busy ? "Waiting for your device…" : "Use passkey"}
          </button>
        )}
        <button type="button" onClick={() => { setUseCode(!useCode); setError(null); }} className="w-full min-h-11 text-xs font-semibold text-accent underline">
          {useCode ? "Use my passkey instead" : "Lost your passkey? Use a recovery code"}
        </button>
        {signOut}
      </div>
    </AuthCard>
  );
}
