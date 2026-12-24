"use client";

import React, { useState } from "react";
import AuthCard from "../../../components/AuthCard";
import NewPassword from "../../../components/NewPassword";
import { Field } from "../../../components/register";
import { postJson } from "../../../lib/api";

const EMPTY = { name: "", domain: "", email: "" };

export default function RegisterInstitutionPage() {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });

  const apply = async (password: string) => {
    setBusy(true);
    try {
      await postJson("/auth/register-institution", {
        institutionName: form.name.trim(),
        domain: form.domain.toLowerCase().trim(),
        email: form.email.toLowerCase().trim(),
        password,
      });
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard wide title="Register an institution" error={error}
      description="You’ll confirm your email, prove you control the web address, and then an administrator reviews the application. Approved institutions appear in our public list."
      success={done && <><b>Application received for {form.name}.</b>Open the link we sent to {form.email} to confirm your address. Then sign in to prove you control {form.domain}. An administrator can approve the institution only after both.</>}>
      <NewPassword ids={["staffPass", "staffConfirmPass"]} action="Apply" busyText="Sending…" busy={busy} onSubmit={apply} onError={setError}>
        <Field id="instName" label="Official name"><input required maxLength={200} autoComplete="organization" value={form.name} onChange={set("name")} /></Field>
        <Field id="instDomain" label="Web address" hint="The main one, for example northbridge.edu.">
          <input required autoCapitalize="none" spellCheck={false} value={form.domain} onChange={set("domain")} />
        </Field>
        <Field id="staffEmail" label="Your work email" hint="You become the owner, and can invite colleagues later.">
          <input type="email" required autoComplete="username" value={form.email} onChange={set("email")} />
        </Field>
      </NewPassword>
    </AuthCard>
  );
}
