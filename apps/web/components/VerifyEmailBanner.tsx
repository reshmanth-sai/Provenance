"use client";

import React, { useState } from "react";
import { MailWarning } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function VerifyEmailBanner() {
  const { user, apiFetch } = useAuth();
  const [status, setStatus] = useState<string | null>(null);

  if (!user || user.emailVerified) return null;

  const resend = async () => {
    setStatus("Sending…");
    try {
      const res = await apiFetch("/auth/resend-verification", { method: "POST" });
      const json = await res.json();
      setStatus(res.ok ? "Sent. Check your inbox." : json.error);
    } catch {
      setStatus("Could not send. Try again.");
    }
  };

  return (
    <div className="mb-6 p-3 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-amber-900">
      <MailWarning className="w-4 h-4 shrink-0" />
      <span className="flex-1 min-w-48">
        Confirm your email ({user.email}). Until then your profile stays private and you cannot request verification.
      </span>
      <span role="status">{status}</span>
      <button type="button" onClick={resend} className="min-h-11 px-3 font-semibold underline">
        Resend email
      </button>
    </div>
  );
}
