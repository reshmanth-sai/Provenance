"use client";

import React, { useState } from "react";
import { Field, s } from "./register";

/** Asks for a new password twice, and passes it on once both match. The server checks the rules again. */
export default function NewPassword({ ids = ["password", "confirm"], action, busyText, busy, onSubmit, onError, children }: {
  ids?: [string, string]; action: string; busyText: string; busy: boolean;
  onSubmit: (password: string) => void; onError: (message: string | null) => void; children?: React.ReactNode;
}) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== again) return onError("The two passwords are different.");
    onError(null);
    onSubmit(password);
  };
  return (
    <form onSubmit={submit} className={s.form}>
      {children}
      <Field id={ids[0]} label="Password" hint="At least 10 characters.">
        <input type="password" required minLength={10} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field id={ids[1]} label="Password again">
        <input type="password" required autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
      </Field>
      <button type="submit" disabled={busy} className={s.button}>{busy ? busyText : action}</button>
    </form>
  );
}
