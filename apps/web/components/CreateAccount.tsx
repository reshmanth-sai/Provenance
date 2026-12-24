"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AuthCard from "./AuthCard";
import NewPassword from "./NewPassword";
import { Field, s } from "./register";
import { useAuth } from "../context/AuthContext";

/** `first` is where a new account starts, `home` where someone already signed in belongs. */
export default function CreateAccount({ title, description, first, home }: { title: string; description: string; first: string; home: string }) {
  const router = useRouter();
  const { user, register } = useAuth();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // While submitting, create() sends the new user to set up a profile instead.
    if (user?.role === "candidate" && !busy) router.push(home);
  }, [user, router, busy, home]);

  const create = async (password: string) => {
    setBusy(true);
    const res = await register(email, password);
    if (res.success) return router.push(first);
    setError(res.error ?? "The account could not be created. Please try again.");
    setBusy(false);
  };

  return (
    <AuthCard title={title} description={description} error={error}>
      <NewPassword ids={["regPassword", "confirmPassword"]} action="Create account" busyText="Creating…" busy={busy} onSubmit={create} onError={setError}>
        <Field id="regEmail" label="Email"><input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      </NewPassword>
      <p style={{ marginTop: 14 }}>
        {home === "/keys"
          ? <Link href="/employers" className={s.link}>How checking works</Link>
          : <Link href="/register/institution" className={s.link}>Register a university or awarding body instead</Link>}
      </p>
    </AuthCard>
  );
}
