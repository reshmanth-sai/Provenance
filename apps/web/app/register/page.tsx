"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AuthCard from "../../components/AuthCard";
import NewPassword from "../../components/NewPassword";
import { Field, s } from "../../components/register";
import { useAuth } from "../../context/AuthContext";

export default function RegisterPage() {
  const router = useRouter();
  const { user, register } = useAuth();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // While submitting, create() sends the new user to set up a profile instead.
    if (user?.role === "candidate" && !busy) router.push("/dashboard");
  }, [user, router, busy]);

  const create = async (password: string) => {
    setBusy(true);
    const res = await register(email, password);
    if (res.success) return router.push("/dashboard/profile");
    setError(res.error ?? "The account could not be created. Please try again.");
    setBusy(false);
  };

  return (
    <AuthCard title="Create your account" description="For people with a degree to prove. Add it, ask the institution to confirm it, and share one link." error={error}>
      <NewPassword ids={["regPassword", "confirmPassword"]} action="Create account" busyText="Creating…" busy={busy} onSubmit={create} onError={setError}>
        <Field id="regEmail" label="Email"><input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      </NewPassword>
      <p style={{ marginTop: 14 }}><Link href="/register/institution" className={s.link}>Register a university or awarding body instead</Link></p>
    </AuthCard>
  );
}
