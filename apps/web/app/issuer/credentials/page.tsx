"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useAuth } from "../../../context/AuthContext";
import { send } from "../../../lib/passkey";
import { Ask, CredentialStatus, Empty, Page, Waiting, issued, s, useLoad } from "../../../components/register";

interface Credential {
  id: string;
  status: string;
  credentialTitle: string;
  issueDate: string | null;
  certificateNumber: string | null;
  holderName: string | null;
  candidate?: { email: string; profile?: { name: string } | null };
}
const holder = (c: Credential) => c.holderName ?? c.candidate?.profile?.name ?? c.candidate?.email ?? "Unknown holder";

export default function CredentialRosterPage() {
  const { apiFetch } = useAuth();
  const { data, error, reload } = useLoad<{ credentials: Credential[] }>("/issuer/credentials", "issuer_staff");
  const [find, setFind] = useState("");
  const [withdrawing, setWithdrawing] = useState<Credential | null>(null);

  const words = find.trim().toLowerCase();
  const list = data?.credentials.filter((c) => !words || `${c.credentialTitle} ${holder(c)} ${c.candidate?.email} ${c.certificateNumber}`.toLowerCase().includes(words));

  return (
    <Page title="Degrees" lede="Everything recorded or requested under your name." actions={<Link href="/issuer/issue" className={s.button}>Issue a degree</Link>}>
      {!data || !list || error ? <Waiting error={error} retry={reload} /> : data.credentials.length === 0 ? (
        <Empty title="Nothing recorded yet."><p>Degrees you issue or confirm are listed here.</p></Empty>
      ) : (
        <>
          <div className={s.field} style={{ marginBottom: 24, maxWidth: 440 }}>
            <label htmlFor="find">Find by name, degree or number</label>
            <input id="find" type="search" value={find} onChange={(e) => setFind(e.target.value)} />
          </div>
          {list.length === 0 ? <Empty title="No match."><p>Try fewer letters, or part of an email address.</p></Empty> : (
            <ul className={s.rows}>
              {list.map((c) => (
                <li key={c.id}>
                  <div className={s.what}>
                    <strong>{c.credentialTitle}</strong>
                    <p>{holder(c)}{c.issueDate && `, ${issued(c.issueDate)}`}{c.certificateNumber && `, no. ${c.certificateNumber}`}</p>
                  </div>
                  <CredentialStatus status={c.status} />
                  <div className={s.actions}>
                    <Link href={`/verify/${c.id}`} className={s.plain} aria-label={`Open the check page for ${c.credentialTitle}, ${holder(c)}`}>Check page</Link>
                    {c.status === "verified" && <button type="button" onClick={() => setWithdrawing(c)} className={s.danger} aria-label={`Withdraw ${c.credentialTitle}, ${holder(c)}`}>Withdraw</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {withdrawing && (
        <Ask title="Withdraw this degree?" action="Withdraw it" danger reason="Reason, for your own record" onClose={() => setWithdrawing(null)}
          onConfirm={async (reason) => { await send(apiFetch, "POST", `/issuer/credentials/${withdrawing.id}/revoke`, { reason }); await reload(); }}>
          Anyone who checks {withdrawing.credentialTitle} for {holder(withdrawing)} will see that you withdrew it. This can’t be undone.
        </Ask>
      )}
    </Page>
  );
}
