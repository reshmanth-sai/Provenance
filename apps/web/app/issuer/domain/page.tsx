"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AuthCard, { buttonClass } from "../../../components/AuthCard";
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
    <div className="space-y-1">
      <dt className="text-xs font-semibold text-gray-700">{label}</dt>
      <dd className="flex items-center gap-2 pl-3 bg-surface border border-gray-300 rounded-lg">
        <code className="flex-1 min-w-0 py-2 text-xs break-all select-all">{value}</code>
        <button type="button" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`} className="min-h-11 px-3 text-xs font-semibold text-accent shrink-0">
          {copied ? "Copied" : "Copy"}
        </button>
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

  if (!proof && !error) {
    return (
      <div role="status" aria-label="Loading" className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-accent"></div>
      </div>
    );
  }

  const next = {
    pending: "An administrator will review your application next.",
    approved: "Your institution is approved.",
    rejected: "Your application was not approved.",
  };

  return (
    <AuthCard
      title={proof ? `Prove you control ${proof.domain}` : "Domain proof"}
      description="Nobody can be approved as your institution without this."
      error={error}
      success={proof?.verifiedAt ? `${proof.domain} is confirmed. ${next[proof.status]}` : null}
    >
      {proof ? (
        <div className="space-y-4">
          <p className="text-xs text-gray-600">
            Add this TXT record where {proof.domain}&apos;s DNS is managed. Your IT team can do this. It is safe to share.
          </p>
          <dl className="space-y-3">
            <CopyRow label="Record name" value={proof.record.name} />
            <CopyRow label="Record value" value={proof.record.value} />
          </dl>
          <p className="text-xs text-gray-500">
            Some DNS providers add the domain for you. If yours does, enter only the part of the name before .{proof.domain}. New records can take a few hours to appear.
          </p>
          <button type="button" onClick={check} disabled={checking} className={buttonClass}>
            {checking ? "Checking…" : "Check the record"}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => load("GET")} className={buttonClass}>Try again</button>
      )}
    </AuthCard>
  );
}
