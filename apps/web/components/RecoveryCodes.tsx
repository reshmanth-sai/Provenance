"use client";

import React, { useState } from "react";
import { buttonClass } from "./AuthCard";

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
    <div className="space-y-4">
      <p className="text-xs text-gray-600">
        <strong>Save these recovery codes now. They will not be shown again.</strong> If you lose your passkey, each code signs you in once. Keep them somewhere safe, such as a password manager.
      </p>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 bg-surface border border-gray-300 rounded-lg font-mono text-xs select-all">
        {codes.map((code) => <li key={code}>{code}</li>)}
      </ul>
      <button type="button" onClick={copy} className="w-full min-h-11 text-sm font-semibold text-accent underline">
        {copied ? "Copied" : "Copy all"}
      </button>
      <button type="button" onClick={onDone} className={buttonClass}>I have saved them</button>
    </div>
  );
}
