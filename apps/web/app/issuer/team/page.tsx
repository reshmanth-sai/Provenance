"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { buttonClass, inputClass } from "../../../components/AuthCard";
import { useAuth } from "../../../context/AuthContext";
import { send } from "../../../lib/passkey";

interface Team {
  domain: string;
  canManage: boolean;
  members: Array<{ id: string; email: string; role: string; isYou: boolean; hasPasskey: boolean }>;
  invites: Array<{ id: string; email: string; role: string; expiresAt: string }>;
}

const roleName = (role: string) => (role === "owner" ? "Owner" : "Staff");

export default function TeamPage() {
  const { user, isLoading, apiFetch } = useAuth();
  const router = useRouter();
  const [team, setTeam] = useState<Team | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("staff");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action?: () => Promise<{ message: string }>) => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      if (action) setMessage((await action()).message);
      setTeam(await send(apiFetch, "GET", "/issuer/team"));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const userId = user?.id;
  useEffect(() => {
    if (isLoading) return;
    if (user?.role !== "issuer_staff") router.push("/login");
    else run();
    // Once per signed-in user: apiFetch is a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isLoading, router]);

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    await run(async () => {
      const result = await send(apiFetch, "POST", "/issuer/team/invites", { email, role });
      setEmail("");
      return result;
    });
  };

  const card = "p-6 bg-surface-card rounded-2xl border border-gray-200 shadow-sm space-y-4";
  const remove = "min-h-11 px-3 text-xs font-semibold text-rose-700 disabled:opacity-40";
  return (
    <div className="max-w-2xl mx-auto space-y-6 py-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-extrabold text-primary">Team</h1>
        <Link href="/issuer/domain" className="text-xs font-semibold text-accent hover:underline">Domain proof</Link>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-700">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-500" />
          <span>{error}</span>
        </div>
      )}
      {message && <p role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800">{message}</p>}

      {team && (
        <>
          <section className={card} aria-labelledby="members">
            <h2 id="members" className="text-base font-bold text-primary">Members</h2>
            <ul className="divide-y divide-gray-100">
              {team.members.map((m) => (
                <li key={m.id} className="py-3 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-primary truncate">{m.email}{m.isYou && " (you)"}</p>
                    <p className="text-xs text-gray-500">{roleName(m.role)}{!m.hasPasskey && ", no passkey yet"}</p>
                  </div>
                  {team.canManage && !m.isYou && (
                    <button type="button" disabled={busy} aria-label={`Remove ${m.email}`} className={remove}
                      onClick={() => confirm(`Remove ${m.email}? They are signed out and lose access immediately.`) && run(() => send(apiFetch, "DELETE", `/issuer/team/members/${m.id}`))}>
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>

          {team.invites.length > 0 && (
            <section className={card} aria-labelledby="invites">
              <h2 id="invites" className="text-base font-bold text-primary">Waiting to join</h2>
              <ul className="divide-y divide-gray-100">
                {team.invites.map((i) => (
                  <li key={i.id} className="py-3 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-primary truncate">{i.email}</p>
                      <p className="text-xs text-gray-500">
                        {roleName(i.role)}, {new Date(i.expiresAt) < new Date() ? "expired" : `expires ${new Date(i.expiresAt).toLocaleDateString()}`}
                      </p>
                    </div>
                    {team.canManage && (
                      <button type="button" disabled={busy} aria-label={`Cancel the invitation to ${i.email}`} className={remove}
                        onClick={() => run(() => send(apiFetch, "DELETE", `/issuer/team/invites/${i.id}`))}>
                        Cancel
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {team.canManage ? (
            <form onSubmit={invite} className={card}>
              <h2 className="text-base font-bold text-primary">Invite a colleague</h2>
              <div className="space-y-1">
                <label htmlFor="email" className="text-xs font-semibold text-gray-700">Email Address</label>
                <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`name@${team.domain}`} className={inputClass} />
              </div>
              <div className="space-y-1">
                <label htmlFor="role" className="text-xs font-semibold text-gray-700">Role</label>
                <select id="role" value={role} onChange={(e) => setRole(e.target.value)} className={inputClass}>
                  <option value="staff">Staff: review and issue credentials</option>
                  <option value="owner">Owner: also manage the team</option>
                </select>
              </div>
              <button type="submit" disabled={busy} className={buttonClass}>Send invitation</button>
              <p className="text-xs text-gray-500">If a colleague loses their passkey and recovery codes, remove them and invite them again.</p>
            </form>
          ) : (
            <p className="text-xs text-gray-500">Only an owner can invite or remove people.</p>
          )}
        </>
      )}
    </div>
  );
}
