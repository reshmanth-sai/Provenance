"use client";

import { useEffect, useState } from "react";
import { notFound } from "next/navigation";
import Seal from "../../../components/Seal";
import { API_BASE } from "../../../lib/config";
import styles from "../../../components/home/home.module.css";
import check from "../verify.module.css";
import Problem from "./Problem";

type EventType = "issued" | "verified" | "rejected" | "revoked";
interface Result {
  credential: { type: string; title: string; institution: string | null; year: number | null; name: string | null };
  verification: { status: string; issuerVerified: boolean };
  integrity: {
    chainValid: boolean;
    fingerprint: string | null;
    events: Array<{ eventType: EventType; position: number; result: string }>;
    checkpoint?: { madeAt: string; stampedBy: string | null; address: string } | null;
  } | null;
}
type Tone = "good" | "bad" | "plain";

const EXAMPLE: Result = {
  credential: { type: "degree", title: "Bachelor of Science", institution: "Westmere University", year: 2024, name: "Maya Lindqvist" },
  verification: { status: "verified", issuerVerified: true },
  integrity: {
    chainValid: true,
    fingerprint: "9c41e7d05ab3682ff0147b9de25c83a61e7f40d8b2956ca3074de18f5b6a29c7",
    events: [{ eventType: "issued", position: 128, result: "valid" }],
  },
};

const EVENTS: Record<EventType, string> = {
  issued: "Issued by the institution",
  verified: "Confirmed by the institution",
  rejected: "Turned down by the institution",
  revoked: "Withdrawn by the institution",
};

function verdict({ credential, verification, integrity }: Result): { tone: Tone; title: string; text: string } {
  const who = credential.institution ?? "The institution";
  if (integrity && !integrity.chainValid) {
    return { tone: "bad", title: "Don’t rely on this record.", text: `Part of ${who}’s record no longer matches what was written at the time. Contact them directly.` };
  }
  switch (verification.status) {
    case "verified":
      return integrity
        ? { tone: "good", title: `${who} confirmed this.`, text: "They checked it against their own records, and it hasn’t changed since." }
        : { tone: "plain", title: "No one vouches for this now.", text: `${who} isn’t an approved institution on Provenance at the moment, so its confirmation doesn’t count.` };
    case "revoked":
      return { tone: "bad", title: `${who} withdrew this.`, text: "It was confirmed once. The institution has since cancelled it." };
    case "pending":
      return { tone: "plain", title: "Waiting for an answer.", text: `${who} has been asked to confirm this and hasn’t replied yet.` };
    case "rejected":
      return { tone: "bad", title: "This was not confirmed.", text: `${who} looked at the request and turned it down.` };
    default:
      return { tone: "plain", title: "Nobody has confirmed this.", text: "It was uploaded by the person it belongs to. That doesn’t make it fake, but no institution vouches for it." };
  }
}

/** `found` comes with the page. Without it, this server could not reach the record, so the browser asks. */
export default function CheckResult({ id, found }: { id: string; found: Result | null }) {
  const example = id === "example";
  const [data, setData] = useState<Result | null>(example ? EXAMPLE : found);
  const [problem, setProblem] = useState<"missing" | "failed" | null>(null);

  useEffect(() => {
    if (example || found) return;
    const stop = new AbortController();
    fetch(`${API_BASE}/verify/${encodeURIComponent(id)}`, { signal: stop.signal })
      .then(async (res) => {
        if (res.status === 404) setProblem("missing");
        else if (!res.ok) setProblem("failed");
        else setData(await res.json());
      })
      .catch(() => { if (!stop.signal.aborted) setProblem("failed"); });
    return () => stop.abort();
  }, [id, example, found]);

  if (problem === "missing") notFound();
  if (problem) {
    return <Problem title="We couldn’t check this just now." text="This says nothing about the degree. Wait a minute and reload the page." />;
  }
  if (!data) {
    return <div className={styles.page}><section className={check.result}><p role="status">Checking the record…</p></section></div>;
  }

  const { credential, integrity } = data;
  const { tone, title, text } = verdict(data);
  const facts = [
    ...(credential.name ? [["Name", credential.name]] : []),
    ["Credential", credential.title],
    ["Kind", credential.type],
    ["Institution", credential.institution ?? "Not on Provenance"],
    ["Year", credential.year ?? "Not given"],
  ];

  return (
    <div className={styles.page}>
      {example && <p className={check.example}>This is an example. Westmere University is made up.</p>}
      <section className={check.result}>
        <div className={check.verdict} data-tone={tone}>
          <h1>{title}</h1>
          <p>{text}</p>
          <dl>
            {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          <p className={check.note}>{credential.name
              ? "The institution recorded this name. Check that it matches the person who sent you this."
              : data.integrity?.chainValid
                ? "The holder’s name isn’t shown here. If you need it, ask them to turn it on. Don’t take a name from anywhere else as confirmed."
                : "No name is confirmed for this. Don’t take one from anywhere else as confirmed."}</p>
        </div>
        {integrity?.fingerprint && (
          <figure className={check.seal}>
            <Seal hash={integrity.fingerprint} bad={tone === "bad"} drawIn />
            <figcaption>This seal is drawn from the record’s fingerprint. No other entry has the same one.</figcaption>
          </figure>
        )}
      </section>

      <section className={check.more}>
        {integrity && (
          <div>
            <h2>What’s on file</h2>
            <ol>
              {integrity.events.map((e) => (
                <li key={e.position}>
                  <b>{EVENTS[e.eventType] ?? e.eventType}</b>
                  <span>Entry {e.position} in the institution’s record.{" "}
                    {e.result === "valid" ? "Unchanged since it was written."
                      : e.result === "modified" ? "This entry has been changed."
                      : e.result === "rewritten" ? "The record was rewritten after it was published, so this entry can’t be trusted."
                      : "An earlier entry was changed, so this one can’t be trusted."}</span>
                </li>
              ))}
            </ol>
            {integrity.checkpoint && (
              <p className={check.checkpoint}>
                Covered by a <a href={integrity.checkpoint.address}>signed public checkpoint</a> made on {new Date(integrity.checkpoint.madeAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
                {integrity.checkpoint.stampedBy && `, with the time confirmed by ${integrity.checkpoint.stampedBy}`}. Rewriting these entries would contradict it.
              </p>
            )}
          </div>
        )}
        {!example && (
          <div>
            <h2>Keep this check</h2>
            <div className={check.qr}>
              <img src={`${API_BASE}/verify/${encodeURIComponent(id)}/qr`} width={132} height={132} alt="QR code that opens this page" />
              <p>Print or save the code. It opens this page again, with the answer as it stands on that day.</p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
