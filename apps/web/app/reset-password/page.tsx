"use client";

import React, { useState } from "react";
import AuthCard from "../../components/AuthCard";
import NewPassword from "../../components/NewPassword";
import { postJson, tokenFromLink } from "../../lib/api";

export default function ResetPasswordPage() {
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (password: string) => {
    setBusy(true);
    try {
      setSuccess(await postJson("/auth/reset-password", { token: tokenFromLink(), password }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title="Choose a new password" description="This signs you out on every device." error={error} success={success}>
      <NewPassword action="Save password" busyText="Saving…" busy={busy} onSubmit={save} onError={setError} />
    </AuthCard>
  );
}
