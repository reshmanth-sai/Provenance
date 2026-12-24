import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Seal from "../../../components/Seal";
import home from "../../../components/home/home.module.css";
import { lookUp } from "../../../lib/lookup";
import Problem from "../../verify/[id]/Problem";
import check from "../../verify/verify.module.css";
import styles from "../institutions.module.css";

interface Institution {
  id: string; name: string; domain: string | null; domainVerifiedAt: string | null; approvedAt: string | null;
  recordValid: boolean; publicKey: string | null;
  summary: { entries: number; fingerprint: string; madeAt: string; stampedBy: string | null } | null;
}
type Params = { params: Promise<{ id: string }> };

/** Shared by the title and the page, so one visit is one lookup. */
const find = cache((id: string) => lookUp(`/institutions/${encodeURIComponent(id)}`));
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "UTC" });

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { data } = await find((await params).id);
  return data ? { title: data.name, description: `What ${data.name} has proved to Provenance, and the public files that check its degrees.` } : { title: "Institution" };
}

export default async function InstitutionPage({ params }: Params) {
  const { id } = await params;
  const { missing, data } = await find(id);
  if (missing) notFound();
  if (!data) return <Problem title="We couldn’t load this just now." text="This says nothing about the institution. Wait a minute and try again." href={`/institutions/${encodeURIComponent(id)}`} link="Try again" />;

  const { name, domain, domainVerifiedAt, approvedAt, recordValid, publicKey, summary } = data as Institution;
  const files = [
    ["did.json", "Public key", "Checks the signature on every degree this institution’s graduates download."],
    ["checkpoints.json", "Signed summaries", "One for each hour its record changed. Keep a copy, and nobody can rewrite the record without you being able to tell."],
    ["withdrawn.json", "Withdrawn degrees", "A signed list that tells a checking tool if a downloaded degree was withdrawn later. It names nobody."],
  ];

  return (
    <div className={home.page}>
      <section className={check.result}>
        <div className={check.verdict} data-tone={recordValid ? "good" : "bad"}>
          <h1>{name}</h1>
          <p>{recordValid
            ? "Can confirm degrees on Provenance. An administrator reviewed its application. That isn’t accreditation, and says nothing about its courses."
            : "Don’t rely on this record. Part of it no longer matches what was written at the time. Contact the institution directly."}</p>
          <dl className={styles.fact}>
            <div><dt>Web address</dt><dd className={styles.exact}>{domain ?? "Not proved"}{domainVerifiedAt && <span>Proved on {day(domainVerifiedAt)}. We don’t check it again after that.</span>}</dd></div>
            {approvedAt && <div><dt>Approved</dt><dd>{day(approvedAt)}</dd></div>}
            <div><dt>Record</dt><dd>{summary
              ? <>{summary.entries.toLocaleString("en")} {summary.entries === 1 ? "entry" : "entries"}<span>In the latest public summary, made on {day(summary.madeAt)}{summary.stampedBy && `, with the time signed by ${summary.stampedBy}`}.</span></>
              : "No public summary yet"}</dd></div>
            {publicKey && <div><dt>Public key</dt><dd className={`${styles.exact} ${styles.key}`}>{publicKey}</dd></div>}
          </dl>
        </div>
        {summary && (
          <figure className={check.seal}>
            <Seal hash={summary.fingerprint} bad={!recordValid} drawIn />
            <figcaption>This seal is drawn from the latest summary. It changes whenever the record grows.</figcaption>
          </figure>
        )}
      </section>

      {publicKey && (
        <section className={check.how}>
          <h2>Public files</h2>
          <ol>
            {files.map(([file, title, text]) => (
              <li key={file}>
                <div><b>{title}</b><p>{text}</p></div>
                <a href={`/institutions/${encodeURIComponent(id)}/${file}`}>{file}</a>
              </li>
            ))}
          </ol>
        </section>
      )}
      <p className={styles.back}><Link href="/institutions">All institutions</Link></p>
    </div>
  );
}
