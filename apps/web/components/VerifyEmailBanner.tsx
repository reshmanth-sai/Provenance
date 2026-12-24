"use client";

import React, { useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import s from "./register/register.module.css";

export default function VerifyEmailBanner() {
  const { user, apiFetch } = useAuth();
  const keys = usePathname() === "/keys";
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
    <div className={s.notice}>
      <b>Confirm your email</b>
      Open the link we sent to {user.email}. {keys ? "Until then you can’t create a key." : "Until then your page stays private and you can’t ask anyone to confirm a degree."}{" "}
      <button type="button" onClick={resend} className={s.link}>Send it again</button> <span role="status">{status}</span>
    </div>
  );
}
