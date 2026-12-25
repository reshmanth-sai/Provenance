"use client";

import React, { useState } from "react";
import AuthCard from "../../components/AuthCard";
import NewPassword from "../../components/NewPassword";
import { postJson, tokenFromLink } from "../../lib/api";

export default function AcceptInvitePage() {
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (password: string) => {
    setBusy(true);
    try {
      setSuccess(await postJson("/auth/accept-invite", { token: tokenFromLink(), password }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title="Join your institution" description="Choose a password for your staff account." error={error} success={success}>
      <NewPassword action="Join" busyText="Joining…" busy={busy} onSubmit={save} onError={setError} />
    </AuthCard>
  );
}
