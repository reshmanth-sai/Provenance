"use client";

import React, { useState } from "react";
import AuthCard from "../../components/AuthCard";
import { s } from "../../components/register";
import { useAuth } from "../../context/AuthContext";
import { postJson, tokenFromLink } from "../../lib/api";

export default function VerifyEmailPage() {
  const { refreshSession } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      setSuccess(await postJson("/auth/verify-email", { token: tokenFromLink() }));
      await refreshSession(); // clears the "confirm your email" banner if signed in here
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthCard title="Confirm your email" description="One click and your address is confirmed." error={error} success={success}>
      <form onSubmit={handleSubmit} className={s.form}>
        {/* A click, not an automatic request: mail scanners open links and would use the token up. */}
        <button type="submit" disabled={submitting} className={s.button}>
          {submitting ? "Confirming…" : "Confirm email"}
        </button>
      </form>
    </AuthCard>
  );
}
