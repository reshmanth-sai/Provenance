"use client";

import React, { useState } from "react";
import { s } from "./register";

/** Shown once, right after the codes are created. */
export default function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
    } catch {
      // No clipboard access: the codes are selectable on screen.
    }
  };
  return (
    <div className={s.form}>
      <p><strong>Save these recovery codes now. They will not be shown again.</strong> If you lose your passkey, each code signs you in once. Keep them somewhere safe, such as a password manager.</p>
      <ul className={s.codes}>{codes.map((code) => <li key={code}>{code}</li>)}</ul>
      <div className={s.actions}>
        <button type="button" onClick={onDone} className={s.button}>I have saved them</button>
        <button type="button" onClick={copy} className={s.link}>{copied ? "Copied" : "Copy all"}</button>
      </div>
    </div>
  );
}
