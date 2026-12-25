"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Ask, Field, Notice, Page, Waiting, day, s, useLoad } from "../../../components/register";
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
  const { apiFetch } = useAuth();
  const { data: team, error, reload } = useLoad<Team>("/issuer/team", "issuer_staff");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("staff");
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Team["members"][number] | null>(null);

  const run = async (method: string, path: string, body?: unknown) => {
    setMessage(null);
    const result = await send(apiFetch, method, path, body);
    setMessage({ text: result.message });
    await reload();
  };
  const attempt = async (action: () => Promise<void>) => {
    setBusy(true);
    await action().catch((err) => setMessage({ text: err.message, bad: true }));
    setBusy(false);
  };

  return (
    <Page title="Team" lede="Colleagues who can review and issue degrees for your institution." narrow
      actions={<Link href="/issuer/domain" className={s.link}>Domain proof</Link>}>
      {message && <Notice tone={message.bad ? "bad" : "plain"}>{message.text}</Notice>}
      {!team || error ? <Waiting error={error} retry={reload} /> : (
        <>
          <ul className={s.rows}>
            {team.members.map((m) => (
              <li key={m.id}>
                <div className={s.what}>
                  <strong>{m.email}{m.isYou && " (you)"}</strong>
                  <p>{roleName(m.role)}{!m.hasPasskey && ", no passkey yet"}</p>
                </div>
                {team.canManage && !m.isYou && (
                  <button type="button" disabled={busy} onClick={() => setRemoving(m)} aria-label={`Remove ${m.email}`} className={`${s.link} ${s.removal}`}>Remove</button>
                )}
              </li>
            ))}
          </ul>

          {team.invites.length > 0 && (
            <section className={s.section}>
              <h2>Waiting to join</h2>
              <ul className={s.rows}>
                {team.invites.map((i) => (
                  <li key={i.id}>
                    <div className={s.what}>
                      <strong>{i.email}</strong>
                      <p>{roleName(i.role)}, {new Date(i.expiresAt) < new Date() ? "invitation expired" : `invited until ${day(i.expiresAt)}`}</p>
                    </div>
                    {team.canManage && (
                      <button type="button" disabled={busy} onClick={() => attempt(() => run("DELETE", `/issuer/team/invites/${i.id}`))}
                        aria-label={`Cancel the invitation to ${i.email}`} className={`${s.link} ${s.removal}`}>Cancel</button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className={s.section}>
            <h2>Invite a colleague</h2>
            {team.canManage ? (
              <form className={s.form} onSubmit={(e) => { e.preventDefault(); attempt(async () => { await run("POST", "/issuer/team/invites", { email, role }); setEmail(""); }); }}>
                <Field id="email" label="Work email"><input type="email" required autoComplete="off" placeholder={`name@${team.domain}`} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
                <Field id="role" label="What they can do">
                  <select value={role} onChange={(e) => setRole(e.target.value)}>
                    <option value="staff">Staff: review and issue degrees</option>
                    <option value="owner">Owner: also manage the team</option>
                  </select>
                </Field>
                <button type="submit" disabled={busy} className={s.button}>Send invitation</button>
                <p className={s.soft}>If someone loses both their passkey and recovery codes, remove them and invite them again.</p>
              </form>
            ) : <p className={s.soft}>Only an owner can invite or remove people.</p>}
          </section>
        </>
      )}
      {removing && (
        <Ask title={`Remove ${removing.email}?`} action="Remove" danger onClose={() => setRemoving(null)} onConfirm={() => run("DELETE", `/issuer/team/members/${removing.id}`)}>
          They are signed out and lose access immediately. The entries they made stay on your record.
        </Ask>
      )}
    </Page>
  );
}
