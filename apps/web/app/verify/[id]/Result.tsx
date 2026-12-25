"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useT, type Words } from "../../../components/Language";
import Seal from "../../../components/Seal";
import { API_BASE } from "../../../lib/config";
import styles from "../../../components/home/home.module.css";
import { checkProof, type Outcomes, type Proof } from "../../../lib/proof";
import check from "../verify.module.css";
import Checks from "./Checks";
import example from "./example.json";
import Problem from "./Problem";

type EventType = "issued" | "verified" | "rejected" | "revoked";
export interface Result {
  credential: { type: string; title: string; institution: string | null; institutionId?: string | null; domain: string | null; year: number | null; name: string | null };
  verification: { status: string; issuerVerified: boolean };
  integrity: {
    chainValid: boolean;
    fingerprint: string | null;
    events: Array<{ eventType: EventType; position: number; result: string }>;
    entriesInRecord: number;
    proof: Proof | null;
    nameSalt: string | null;
  } | null;
}
type Tone = "good" | "bad" | "plain";

const { key: EXAMPLE_KEY, ...EXAMPLE } = example as unknown as Result & { key: string };

const EVENTS = {
  issued: "Issued by the institution",
  verified: "Confirmed by the institution",
  rejected: "Turned down by the institution",
  revoked: "Withdrawn by the institution",
} as const;

export function verdict({ credential, verification, integrity }: Result, outcomes: Outcomes | null, t: Words): { tone: Tone; title: string; text: string } {
  const who = credential.institution ?? t("The institution");
  if (integrity && !integrity.chainValid) {
    return { tone: "bad", title: t("Don’t rely on this record."), text: t("Part of {who}’s record no longer matches what was written at the time. Contact them directly.", { who }) };
  }
  if (outcomes && Object.values(outcomes).includes("bad")) {
    return { tone: "bad", title: t("Don’t rely on this page."), text: t("Your browser redid our checks, and one of them doesn’t match. Contact {who} directly.", { who }) };
  }
  switch (verification.status) {
    case "verified":
      return integrity
        ? { tone: "good", title: t("{who} confirmed this.", { who }), text: t("They checked it against their own records, and it hasn’t changed since.") }
        : { tone: "plain", title: t("No one vouches for this now."), text: t("{who} isn’t an approved institution on Provenance at the moment, so its confirmation doesn’t count.", { who }) };
    case "revoked":
      return { tone: "bad", title: t("{who} withdrew this.", { who }), text: t("It was confirmed once. The institution has since cancelled it.") };
    case "pending":
      return { tone: "plain", title: t("Waiting for an answer."), text: t("{who} has been asked to confirm this and hasn’t replied yet.", { who }) };
    case "rejected":
      return { tone: "bad", title: t("This was not confirmed."), text: t("{who} looked at the request and turned it down.", { who }) };
    default:
      return { tone: "plain", title: t("Nobody has confirmed this."), text: t("It was uploaded by the person it belongs to. That doesn’t make it fake, but no institution vouches for it.") };
  }
}

/** `found` comes with the page. Without it, this server could not reach the record, so the browser asks. */
export default function CheckResult({ id, found }: { id: string; found: Result | null }) {
  const t = useT();
  const isExample = id === "example";
  const [data, setData] = useState<Result | null>(isExample ? EXAMPLE : found);
  const [problem, setProblem] = useState<"missing" | "failed" | null>(null);

  useEffect(() => {
    if (isExample || found) return;
    const stop = new AbortController();
    fetch(`${API_BASE}/verify/${encodeURIComponent(id)}`, { signal: stop.signal })
      .then(async (res) => {
        if (res.status === 404) setProblem("missing");
        else if (!res.ok) setProblem("failed");
        else setData(await res.json());
      })
      .catch(() => { if (!stop.signal.aborted) setProblem("failed"); });
    return () => stop.abort();
  }, [id, isExample, found]);

  const [outcomes, setOutcomes] = useState<Outcomes | null>(null);
  useEffect(() => {
    if (!data) return;
    let current = true;
    checkProof(isExample ? "example" : id, data, isExample ? EXAMPLE_KEY : undefined)
      .catch((): Outcomes => ({ details: "unknown", included: "unknown", signed: "unknown" }))
      .then((o) => { if (current) setOutcomes(o); });
    return () => { current = false; };
  }, [id, isExample, data]);

  if (problem === "missing") notFound();
  if (problem) {
    return <Problem title={t("We couldn’t check this just now.")} text={t("This says nothing about the degree. Wait a minute and reload the page.")} />;
  }
  if (!data) {
    return <div className={styles.page}><section className={check.result}><p role="status">{t("Checking the record…")}</p></section></div>;
  }

  const { credential, integrity } = data;
  const { tone, title, text } = verdict(data, outcomes, t);
  const facts = [
    ...(credential.name ? [[t("Name"), credential.name]] : []),
    [t("Credential"), credential.title],
    [t("Kind"), t(credential.type as "degree")],
    [t("Institution"), credential.institutionId ? <Link key="i" href={`/institutions/${credential.institutionId}`} prefetch={false}>{credential.institution}</Link> : credential.institution ?? t("Not on Provenance")],
    [t("Year"), credential.year ?? t("Not given")],
  ];

  return (
    <div className={styles.page}>
      {isExample && <p className={check.example}>{t("This is an example. Westmere University is made up, but your browser runs the real checks on it.")}</p>}
      <section className={check.result}>
        <div className={check.verdict} data-tone={tone}>
          <h1>{title}</h1>
          <p>{text}</p>
          <dl>
            {facts.map(([k, v]) => <div key={k as string}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          <p className={check.note}>{credential.name
              ? t("The institution recorded this name. Check that it matches the person who sent you this.")
              : data.integrity?.chainValid
                ? t("The holder’s name isn’t shown here. If you need it, ask them whether they can turn it on. Don’t take a name from anywhere else as confirmed.")
                : t("No name is confirmed for this. Don’t take one from anywhere else as confirmed.")}</p>
        </div>
        {integrity?.fingerprint && (
          <figure className={check.seal}>
            <Seal hash={integrity.fingerprint} bad={tone === "bad"} drawIn />
            <figcaption>{t("This seal is drawn from the record’s fingerprint. No other entry has the same one.")}</figcaption>
          </figure>
        )}
      </section>

      {integrity?.proof && (
        <Checks who={credential.institution ?? t("The institution")} domain={credential.domain} named={credential.name !== null} entries={integrity.entriesInRecord} proof={integrity.proof} outcomes={outcomes} />
      )}

      <section className={check.more}>
        {integrity && (
          <div>
            <h2>{t("What’s on file")}</h2>
            <ol>
              {integrity.events.map((e) => (
                <li key={e.position}>
                  <b>{t(EVENTS[e.eventType])}</b>
                  <span>{t("Entry {n} in the institution’s record.", { n: e.position })}{" "}
                    {e.result === "valid" ? t("Unchanged since it was written.")
                      : e.result === "modified" ? t("This entry has been changed.")
                      : e.result === "rewritten" ? t("The record was rewritten after it was published, so this entry can’t be trusted.")
                      : t("An earlier entry was changed, so this one can’t be trusted.")}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        {!isExample && (
          <div>
            <h2>{t("Keep this check")}</h2>
            <div className={check.qr}>
              <img src={`${API_BASE}/verify/${encodeURIComponent(id)}/qr`} width={132} height={132} alt={t("QR code that opens this page")} />
              <p>{t("Print or save the code. It opens this page again, with the answer as it stands on that day.")}</p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
