"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../context/AuthContext";
import NotifyDevice from "../../components/NotifyDevice";
import ShareLink from "../../components/ShareLink";
import { send } from "../../lib/passkey";
import { CredentialStatus, Empty, Mark, Notice, Page, Waiting, issued, s, useLoad } from "../../components/register";

interface Credential {
  id: string;
  status: string;
  type: string;
  title: string;
  institution: string | null;
  issueDate: string | null;
  documentId: string | null;
  fingerprint: string | null;
  rejectionReason: string | null;
}

export default function CandidateDashboard() {
  const { user, apiFetch } = useAuth();
  const { data, error, reload } = useLoad<{ credentials: Credential[] }>("/candidate/credentials", "candidate");
  const [profile, setProfile] = useState<{ publicUsername: string; showName: boolean } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);

  const userId = user?.id;
  useEffect(() => {
    // Only decides which links to offer, so a failure here can wait for the next visit.
    if (userId) send(apiFetch, "GET", "/candidate/profile").then((r) => setProfile(r.profile ?? null)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const ask = async (c: Credential) => {
    setAsking(c.id);
    setMessage(null);
    try {
      const result = await send(apiFetch, "POST", `/documents/${c.documentId}/request-verification`);
      setMessage({
        text: result.institutionInvite
          ? `${c.institution} is not on Provenance yet, so no one has been contacted. Your request is saved until they join.`
          : `Sent to ${c.institution} for review.`,
      });
      await reload();
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true });
    } finally {
      setAsking(null);
    }
  };

  const list = data?.credentials;
  const confirmed = list?.filter((c) => c.status === "verified").length ?? 0;
  const lede = !list?.length ? "Each one gets its own seal once the institution confirms it."
    : confirmed === list.length ? "All confirmed by the institutions that awarded them."
    : `${confirmed} of ${list.length} confirmed by the institution that awarded it.`;

  return (
    <Page
      title="Your degrees"
      lede={lede}
      actions={<>
        {profile ? <Link href={`/u/${profile.publicUsername}`} className={s.plain}>See public page</Link> : <Link href="/dashboard/profile" className={s.plain}>Set up your public page</Link>}
        <Link href="/dashboard/upload" className={s.button}>Add a degree</Link>
      </>}
    >
      {message && <Notice tone={message.bad ? "bad" : "plain"}>{message.text}</Notice>}
      {confirmed > 0 && profile && !profile.showName && (
        <Notice>
          <b>Your name isn’t on your check pages.</b>
          Whoever checks a degree has to ask you if it’s yours. <Link href="/dashboard/profile">Show my name</Link>
        </Notice>
      )}
      {!list || error ? <Waiting error={error} retry={reload} /> : list.length === 0 ? (
        <Empty title="Nothing here yet.">
          <p>Add a photo or PDF of a degree or certificate. Then ask the institution to confirm it, and share one link with anyone who needs to check.</p>
          <Link href="/dashboard/upload" className={s.button}>Add your first</Link>
        </Empty>
      ) : (
        <ul className={s.rows}>
          {list.map((c) => (
            <li key={c.id}>
              <Mark hash={c.fingerprint} bad={c.status === "revoked"} />
              <div className={s.what}>
                <strong>{c.title}</strong>
                <p>{c.institution ?? "No institution given"}{c.issueDate && `, ${issued(c.issueDate)}`}</p>
                {c.rejectionReason && <p className={s.why}>{c.institution} said: {c.rejectionReason}</p>}
                {c.status === "unverified" && <p>Only {c.institution ?? "the institution"} can confirm this. So far nobody has.</p>}
              </div>
              <CredentialStatus status={c.status} />
              <div className={s.actions}>
                {c.documentId && (c.status === "unverified" || c.status === "rejected") && (
                  <button type="button" onClick={() => ask(c)} disabled={asking !== null} className={s.button}>
                    {asking === c.id ? "Sending…" : c.status === "rejected" ? "Ask again" : "Ask them to confirm"}<span className="sr-only">: {c.title}</span>
                  </button>
                )}
                {c.status === "verified" && <ShareLink path={`/verify/${c.id}`} title={c.title} className={s.button} />}
                <Link href={`/verify/${c.id}`} className={s.plain} aria-label={`Open the check page for ${c.title}`}>Check page</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list && user && <NotifyDevice email={user.email} />}
    </Page>
  );
}
