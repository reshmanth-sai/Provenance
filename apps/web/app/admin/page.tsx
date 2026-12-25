"use client";

import React from "react";
import Link from "next/link";
import { Notice, Page, Waiting, s, useLoad } from "../../components/register";

type Counts = Record<string, number>;
interface Stats { users: Counts; issuers: Counts; credentials: Counts; security: Counts }

const GROUPS: Array<{ key: keyof Stats; title: string; href?: string; link?: string; lines: Array<[string, string]> }> = [
  { key: "issuers", title: "Institutions", href: "/admin/institutions", link: "Review institutions", lines: [["pending", "Waiting for review"], ["approved", "Approved"], ["rejected", "Turned down"]] },
  { key: "credentials", title: "Degrees", lines: [["verified", "Confirmed"], ["pending", "Waiting for an answer"], ["unverified", "Not confirmed yet"], ["rejected", "Not confirmed"], ["revoked", "Withdrawn"]] },
  { key: "users", title: "People", href: "/admin/users", link: "See everyone", lines: [["candidate", "Graduates"], ["issuer_staff", "Institution staff"], ["platform_admin", "Administrators"]] },
  { key: "security", title: "Security events", href: "/admin/audit-log", link: "Open the log", lines: [["alerts", "Alerts"], ["warnings", "Warnings"]] },
];

export default function AdminDashboardPage() {
  const { data, error, reload } = useLoad<{ stats: Stats }>("/admin/stats", "platform_admin");
  const waiting = data?.stats.issuers.pending ?? 0;
  return (
    <Page title="Overview" lede="All counts are since the beginning.">
      {!data || error ? <Waiting error={error} retry={reload} /> : (
        <>
          {waiting > 0 && <Notice><b>{waiting} {waiting === 1 ? "institution is" : "institutions are"} waiting for review.</b><Link href="/admin/institutions">Review now</Link></Notice>}
          <div className={s.numbers}>
            {GROUPS.map((g) => (
              <section key={g.key}>
                <h2>{g.title}</h2>
                <dl className={s.facts}>{g.lines.map(([k, label]) => <div key={k}><dt>{label}</dt><dd>{(data.stats[g.key][k] ?? 0).toLocaleString()}</dd></div>)}</dl>
                {g.href && <Link href={g.href} className={s.link}>{g.link}</Link>}
              </section>
            ))}
          </div>
        </>
      )}
    </Page>
  );
}
