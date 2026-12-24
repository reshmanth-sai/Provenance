"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AuthCard, { SIGN_IN } from "../../components/AuthCard";
import { Field, s } from "../../components/register";
import { useAuth } from "../../context/AuthContext";
import { homeFor } from "../../lib/home";

export default function LoginPage() {
  const router = useRouter();
  const { user, login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) router.push(homeFor(user));
  }, [user, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = await login(email, password);
    if (res.success) return; // the effect above moves on
    setError(res.error ?? "That email and password don’t match.");
    setBusy(false);
  };

  return (
    <AuthCard title={SIGN_IN} description="For graduates, employers, institution staff and administrators. Checking a degree needs no account." error={error}>
      <form onSubmit={submit} className={s.form}>
        <Field id="email" label="Email"><input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field id="password" label="Password"><input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <button type="submit" disabled={busy} className={s.button}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      <div className={s.actions} style={{ marginTop: 14, columnGap: 26 }}>
        <Link href="/forgot-password" className={s.link}>Forgot your password?</Link>
        <Link href="/register" className={s.link}>Create an account</Link>
      </div>
    </AuthCard>
  );
}
