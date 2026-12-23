"use client";

import React, { useState } from "react";
import AuthCard from "../../components/AuthCard";
import { Field, s } from "../../components/register";
import { postJson } from "../../lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      setSuccess(await postJson("/auth/forgot-password", { email }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthCard title="Forgot your password?" description="Enter your email and we will send you a link to set a new one." error={error} success={success}>
      <form onSubmit={handleSubmit} className={s.form}>
        <Field id="email" label="Email"><input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <button type="submit" disabled={submitting} className={s.button}>{submitting ? "Sending…" : "Send reset link"}</button>
      </form>
    </AuthCard>
  );
}
