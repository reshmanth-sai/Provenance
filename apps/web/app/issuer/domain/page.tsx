"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AuthCard from "../../../components/AuthCard";
import { s } from "../../../components/register";
import { useAuth } from "../../../context/AuthContext";

interface DomainProof {
  institution: string;
  domain: string;
  status: "pending" | "approved" | "rejected";
  verifiedAt: string | null;
  record: { name: string; value: string };
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // No clipboard access: the value is selectable on screen.
    }
  };
  return (
    <div className={s.field}>
      <dt>{label}</dt>
      <dd className={s.copy}>
        <code>{value}</code>
        <button type="button" onClick={copy} aria-label={`${copied ? "Copied" : "Copy"} ${label.toLowerCase()}`} className={s.link}>{copied ? "Copied" : "Copy"}</button>
      </dd>
    </div>
  );
}

export default function IssuerDomainPage() {
  const { user, isLoading, apiFetch } = useAuth();
  const router = useRouter();
  const [proof, setProof] = useState<DomainProof | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const load = async (method: "GET" | "POST") => {
    setError(null);
    try {
      const res = await apiFetch(method === "GET" ? "/issuer/domain" : "/issuer/domain/verify", { method });
      const json = await res.json();
      if (res.ok) setProof(json);
      else setError(json.error);
    } catch {
      setError("The server could not be reached. Please try again.");
    }
  };

  const userId = user?.id;
  useEffect(() => {
    if (isLoading) return;
    if (user?.role !== "issuer_staff") router.push("/login");
    else load("GET");
    // Once per signed-in user: apiFetch is a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isLoading, router]);

  const check = async () => {
    setChecking(true);
    await load("POST");
    setChecking(false);
  };

  if (!proof && !error) return <p role="status">Loading…</p>;

  const next = {
    pending: "An administrator will review your application next.",
    approved: "Your institution is approved.",
    rejected: "Your application was not approved.",
  };

  return (
    <AuthCard
      wide
      title={proof ? `Prove you control ${proof.domain}` : "Domain proof"}
      description="No institution can be approved for a web address without this."
      error={error}
      success={proof?.verifiedAt ? `${proof.domain} is confirmed. ${next[proof.status]}` : null}
    >
      {proof ? (
        <div className={s.form}>
          <p>
            Add this TXT record where {proof.domain}&apos;s DNS is managed. Your IT team can do this. It is safe to share.
          </p>
          <dl className={s.form}>
            <CopyRow label="Record name" value={proof.record.name} />
            <CopyRow label="Record value" value={proof.record.value} />
          </dl>
          <p className={s.soft}>
            Some DNS providers add the domain for you. If yours does, enter only the part of the name before .{proof.domain}. New records can take a few hours to appear.
          </p>
          <button type="button" onClick={check} disabled={checking} className={s.button}>
            {checking ? "Checking…" : "Check the record"}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => load("GET")} className={s.button}>Try again</button>
      )}
    </AuthCard>
  );
}
