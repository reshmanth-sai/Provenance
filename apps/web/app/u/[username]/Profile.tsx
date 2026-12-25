"use client";

import React, { useEffect, useState } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { CredentialStatus, Empty, Page, Waiting, issued, s } from "../../../components/register";
import { API_BASE } from "../../../lib/config";

interface Item { id: string; title: string; institution?: string | null; claimedInstitution?: string | null; issueDate: string | null; status: string; nameMatches?: boolean | null }
interface Found {
  candidate: { name: string; headline: string | null; bio: string | null; avatarUrl: string | null };
  credentials: { verified: Item[]; revoked: Item[]; unconfirmed: Item[] };
}

const GROUPS = [
  ["verified", "Confirmed", "The institution checked its own records and stands behind these."],
  ["unconfirmed", "Not confirmed yet", "Added by the person themselves. No institution vouches for these so far."],
  ["revoked", "Withdrawn", "Confirmed once, then cancelled by the institution."],
] as const;

/** `found` comes with the page. Without it, this server could not reach the API, so the browser asks. */
export default function Profile({ username, found }: { username: string; found: Found | null }) {
  const [data, setData] = useState<Found | null>(found);
  const [problem, setProblem] = useState<"missing" | Error | null>(null);

  const load = async () => {
    setProblem(null);
    try {
      const res = await fetch(`${API_BASE}/u/${encodeURIComponent(username)}`);
      if (res.status === 404) return setProblem("missing");
      if (!res.ok) throw new Error();
      setData(await res.json());
    } catch {
      setProblem(new Error("This says nothing about the person. Wait a minute and try again."));
    }
  };
  useEffect(() => {
    if (!found) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username]);

  if (problem === "missing") notFound();
  if (!data) return <div className={s.page}><Waiting error={problem} retry={load} /></div>;

  const { candidate, credentials } = data;
  const none = GROUPS.every(([key]) => credentials[key].length === 0);
  return (
    <Page title={candidate.name} lede={candidate.headline}
      // eslint-disable-next-line @next/next/no-img-element
      actions={candidate.avatarUrl && <img src={candidate.avatarUrl} alt="" width={96} height={96} referrerPolicy="no-referrer" style={{ borderRadius: 3, objectFit: "cover", width: 96, height: 96 }} />}>
      {candidate.bio && <p style={{ maxWidth: "42em", whiteSpace: "pre-line" }}>{candidate.bio}</p>}
      {none && <Empty title="No degrees shared yet." />}
      {GROUPS.map(([key, title, meaning]) => credentials[key].length > 0 && (
        <section key={key} className={s.section}>
          <h2>{title}</h2>
          <p className={s.soft} style={{ marginBottom: 18 }}>{meaning}</p>
          <ul className={s.rows}>
            {credentials[key].map((c) => (
              <li key={c.id}>
                <div className={s.what}>
                  <strong>{c.title}</strong>
                  {/* The server writes the date in its own language, which may not be the reader’s. */}
                  <p suppressHydrationWarning>{c.institution ?? c.claimedInstitution ?? "No institution given"}{c.issueDate && `, ${issued(c.issueDate)}`}</p>
                  {c.nameMatches === false && <p className={s.why}>The institution recorded this under a different name than the one on this page.</p>}
                  {c.nameMatches === null && <p>We can’t confirm the name for this one.</p>}
                </div>
                <CredentialStatus status={c.status === "verification_requested" ? "pending" : c.status} />
                <Link href={`/verify/${c.id}`} className={key === "verified" ? s.button : s.plain} aria-label={`Check it: ${c.title}`}>Check it</Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}
