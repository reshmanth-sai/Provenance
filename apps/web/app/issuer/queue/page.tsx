"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Empty, Page, Status, Tabs, Waiting, day, s, useLoad, type Tone } from "../../../components/register";

interface Request {
  id: string;
  status: "pending" | "approved" | "rejected";
  requestedAt: string;
  credential: { credentialTitle: string; document?: { analysisStatus: string; analyses: Array<{ severity: string }> } | null };
  candidate: { email: string; profile?: { name: string } | null };
}

const STATUS: Record<Request["status"], [Tone, string]> = { pending: ["wait", "Waiting for you"], approved: ["good", "Confirmed"], rejected: ["bad", "Turned down"] };
const NONE = { pending: "Nobody is waiting.", approved: "Nothing confirmed yet.", rejected: "Nothing turned down.", all: "No requests yet." };

export default function VerificationQueuePage() {
  const { data, error, reload } = useLoad<{ verificationRequests: Request[] }>("/issuer/verification-requests", "issuer_staff");
  const [show, setShow] = useState<Request["status"] | "all">("pending");
  const all = data?.verificationRequests ?? [];
  const waiting = all.filter((r) => r.status === "pending").length;
  const list = all.filter((r) => show === "all" || r.status === show);

  return (
    <Page title="Requests" lede="People asking you to confirm a degree they say you awarded. Check each one against your own records."
      actions={<Link href="/issuer/issue" className={s.button}>Issue a degree</Link>}>
      {!data || error ? <Waiting error={error} retry={reload} /> : (
        <>
          <Tabs label="Show" value={show} onChange={setShow}
            options={[["pending", `Waiting (${waiting})`], ["approved", "Confirmed"], ["rejected", "Turned down"], ["all", `All (${all.length})`]]} />
          {list.length === 0 ? (
            <Empty title={NONE[show]}>{show === "pending" && <p>New requests appear here when a graduate names your institution.</p>}</Empty>
          ) : (
            <ul className={s.rows}>
              {list.map((r) => {
                const flags = r.credential.document?.analyses.filter((a) => a.severity === "review_recommended").length ?? 0;
                const [tone, label] = STATUS[r.status];
                return (
                  <li key={r.id}>
                    <div className={s.what}>
                      <strong>{r.credential.credentialTitle}</strong>
                      <p>{r.candidate.profile?.name ?? r.candidate.email}, asked on {day(r.requestedAt)}</p>
                      {r.status === "pending" && flags > 0 && <p className={s.why}>The checks noticed {flags} {flags === 1 ? "thing" : "things"} to look at.</p>}
                    </div>
                    <Status tone={tone}>{label}</Status>
                    <Link href={`/issuer/queue/${r.id}`} className={r.status === "pending" ? s.button : s.plain} aria-label={`${r.status === "pending" ? "Review" : "Open"} ${r.credential.credentialTitle}`}>
                      {r.status === "pending" ? "Review" : "Open"}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Page>
  );
}
