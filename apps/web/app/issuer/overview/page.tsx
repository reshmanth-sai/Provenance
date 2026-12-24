"use client";

import React from "react";
import Link from "next/link";
import { Notice, Page, Waiting, s, useLoad } from "../../../components/register";

interface Overview {
  waiting: { count: number; oldest: string | null };
  answers: { count: number; medianSeconds: number | null };
  totals: { confirmed: number; issued: number; withdrawn: number; turnedDown: number };
  months: Array<{ month: string; added: number }>;
}

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
function wait(seconds: number): string {
  const hours = seconds / 3600;
  if (hours < 1) return "Under an hour";
  return hours < 48 ? plural(Math.round(hours), "hour") : plural(Math.round(hours / 24), "day");
}
const monthName = (month: string, options: Intl.DateTimeFormatOptions) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, { ...options, timeZone: "UTC" });

export default function OverviewPage() {
  const { data, error, reload } = useLoad<Overview>("/issuer/overview", "issuer_staff");
  if (!data || error) return <Page title="Overview"><Waiting error={error} retry={reload} /></Page>;

  const { waiting, answers, totals, months } = data;
  const oldest = waiting.oldest && wait((Date.now() - new Date(waiting.oldest).getTime()) / 1000);
  const tallest = Math.max(...months.map((m) => m.added));
  const lines = (rows: Array<[string, string | number]>) => <dl className={s.facts}>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v.toLocaleString()}</dd></div>)}</dl>;

  return (
    <Page title="Overview" lede="How long graduates wait for you, and what you’ve added to your record.">
      {waiting.count > 0 && <Notice><b>{waiting.count === 1 ? "1 request is waiting." : `${waiting.count.toLocaleString()} requests are waiting.`}</b><Link href="/issuer/queue">Review {waiting.count === 1 ? "it" : "them"}</Link></Notice>}
      <div className={s.numbers}>
        <section>
          <h2>Requests</h2>
          {lines([["Waiting now", waiting.count], ["Longest wait now", oldest ?? "None"], ["Typical time to answer", answers.medianSeconds === null ? "No answers yet" : wait(answers.medianSeconds)], ["Turned down", totals.turnedDown]])}
          {answers.count > 1 && <p className={s.soft} style={{ marginTop: 14 }}>Half of your {answers.count.toLocaleString()} answers in the past 12 months were quicker than the typical time.</p>}
        </section>
        <section>
          <h2>Your record</h2>
          {lines([["Issued by you", totals.issued], ["Confirmed on request", totals.confirmed], ["Withdrawn since", totals.withdrawn]])}
          <Link href="/issuer/chain" className={s.link} style={{ marginTop: 14 }}>Open the record</Link>
        </section>
      </div>
      <section className={s.section}>
        <h2>Degrees added each month</h2>
        {tallest === 0 ? <p className={s.soft}>You haven’t issued or confirmed a degree in the past 12 months.</p> : (
          <ol className={s.bars}>
            {months.map(({ month, added }, i) => (
              <li key={month}>
                <span className="sr-only">{monthName(month, { month: "long", year: "numeric" })}: {plural(added, "degree")}</span>
                <div className={s.column} aria-hidden="true">
                  {added > 0 && <><b title={added.toLocaleString()}>{added < 1000 ? added : added.toLocaleString(undefined, { notation: "compact" })}</b><i style={{ height: `${(added / tallest) * 80}%` }} /></>}
                </div>
                <div className={s.month} aria-hidden="true">
                  {monthName(month, { month: "short" })}
                  <small>{(i === 0 || month.endsWith("-01")) && month.slice(0, 4)}</small>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </Page>
  );
}
