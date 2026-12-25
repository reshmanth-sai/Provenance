"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Ask, Field, KINDS, Mark, Notice, Page, issued, s } from "../../../../components/register";
import { useAuth } from "../../../../context/AuthContext";
import { dateOrder, decode, isoDate, readDegrees, type Order, type Row } from "../../../../lib/csv";
import { send } from "../../../../lib/passkey";

interface Report { ready: number[]; recorded: number[]; problems: Array<{ row: number; message: string }> }
interface Loaded { name: string; rows: Row[]; ignored: string[]; order: Order | "both" | null }

const COLUMNS = [
  ["Email", "The graduate’s own address. They get a link there."],
  ["Name", "As it is on your records."],
  ["Title", "As printed, for example Bachelor of Science in Physics."],
  ["Date", "The day it was awarded, like 2026-06-30."],
  ["Kind", "Degree, certificate, transcript or licence. Empty means degree."],
  ["Certificate number", "Optional."],
];
const FIRST = 20;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const kindOf = (value: string) => KINDS.find(([v]) => v === value)?.[1] ?? value;

export default function IssueManyPage() {
  const { user, isLoading, apiFetch } = useAuth();
  const router = useRouter();
  const [file, setFile] = useState<Loaded | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState<Array<{ id: string; contentHash: string }> | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    if (!isLoading && user?.role !== "issuer_staff") router.push("/login");
  }, [user, isLoading, router]);

  const payload = ({ rows, order }: Loaded) => rows.map(({ line: _line, ...row }) => ({ ...row, issueDate: isoDate(row.issueDate, order === "month" ? "month" : "day") }));

  const check = async (next: Loaded) => {
    const run = ++latest.current;
    setFile(next);
    setReport(null);
    setError(null);
    setAll(false);
    if (next.order === "both") return setBusy(false); // the reader has to say which way round the dates are
    setBusy(true);
    try {
      const answer = await send(apiFetch, "POST", "/issuer/credentials/bulk", { rows: payload(next), check: true });
      if (run === latest.current) setReport(answer);
    } catch (e) {
      if (run === latest.current) setError((e as Error).message);
    } finally {
      if (run === latest.current) setBusy(false);
    }
  };

  const choose = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const picked = input.files?.[0];
    if (!picked) return;
    try {
      const { rows, ignored } = readDegrees(decode(await picked.arrayBuffer()));
      await check({ name: picked.name, rows, ignored, order: dateOrder(rows) });
    } catch (err) {
      latest.current++;
      setBusy(false);
      setFile(null);
      setReport(null);
      setError((err as Error).message);
    } finally {
      input.value = ""; // so the same file can be chosen again after it is fixed
    }
  };

  if (isLoading || user?.role !== "issuer_staff") return null;

  if (done) {
    return (
      <Page title={done.length === 0 ? "These were already on your record." : done.length === 1 ? "It’s on your record." : `${done.length} degrees are on your record.`}
        lede={done.length === 0 ? "Nothing was added twice." : "Each has its own seal and check page. We’re emailing each graduate now."}>
        <div className={s.seals}>{done.slice(0, 12).map((d) => <Mark key={d.id} hash={d.contentHash} />)}</div>
        <div className={s.actions}>
          <Link href="/issuer/credentials" className={s.button}>See your degrees</Link>
          <button type="button" onClick={() => { setDone(null); setFile(null); setReport(null); }} className={s.plain}>Issue another file</button>
        </div>
      </Page>
    );
  }

  const dated = file && payload(file);
  const ready = report?.ready ?? [];
  const blocked = (report?.problems.length ?? 0) > 0;

  return (
    <Page title="Issue from a file" lede="For a whole class at once. You can check every line before anything is recorded." narrow>
      <div className={s.form}>
        <div className={s.field}>
          <label htmlFor="degreesFile">The file</label>
          <div className={s.drop} data-over={over} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
            <b>{file ? file.name : "Choose a CSV file, or drop it here"}</b>
            <span className={s.soft}>{file ? "Choose again to replace it" : "Up to 500 degrees"}</span>
            <input id="degreesFile" type="file" accept=".csv,text/csv" onChange={choose} />
          </div>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        {busy && <p role="status" className={s.soft}>Checking every line…</p>}
        {file?.order === "both" && (
          <Field id="dateOrder" label="Which comes first in your dates?" hint={`The file has ${file.rows.find((r) => /^\d{1,2}\D/.test(r.issueDate))?.issueDate}, which can be read two ways.`}>
            <select value="" onChange={(e) => check({ ...file, order: e.target.value as Order })}>
              <option value="" disabled>Choose one</option>
              <option value="day">The day</option>
              <option value="month">The month</option>
            </select>
          </Field>
        )}
      </div>

      {!file && (
        <section className={s.section}>
          <h2>What goes in it</h2>
          <dl className={s.facts}>{COLUMNS.map(([name, text]) => <div key={name}><dt>{name}</dt><dd className={s.meaning}>{text}</dd></div>)}</dl>
          <p className={s.after}><a href="/provenance-degrees.csv" download className={s.plain}>Download an empty file</a></p>
        </section>
      )}

      {file && dated && report && (
        <section className={s.section}>
          <h2>{blocked ? "Nothing can be recorded yet." : ready.length ? `${count(ready.length, "degree")} ready to record.` : "Nothing new in this file."}</h2>
          <div role="status">
            {blocked && <p className={s.soft}>Fix {report.problems.length === 1 ? "this" : "these"} in your file, save it, and choose it again.</p>}
            {report.recorded.length > 0 && <p className={s.soft}>{count(report.recorded.length, "line is", "lines are")} already on your record, so {report.recorded.length === 1 ? "it’s" : "they’re"} left out.</p>}
            {file.ignored.length > 0 && <p className={s.soft}>We don’t use {file.ignored.length === 1 ? "this column" : "these columns"}: {file.ignored.join(", ")}.</p>}
          </div>
          {blocked ? (
            <ul className={`${s.rows} ${s.after}`}>
              {report.problems.slice(0, all ? undefined : FIRST).map((p, i) => (
                <li key={i}><div className={s.what}><strong>Line {file.rows[p.row].line}{file.rows[p.row].holderName && `, ${file.rows[p.row].holderName}`}</strong><p>{p.message}.</p></div></li>
              ))}
            </ul>
          ) : ready.length > 0 && (
            <ul className={`${s.rows} ${s.after}`}>
              {ready.slice(0, all ? undefined : FIRST).map((i) => (
                <li key={i}>
                  <div className={s.what}>
                    <strong>{dated[i].holderName}</strong>
                    <p>{dated[i].credentialTitle}, {issued(dated[i].issueDate)}</p>
                    <p>{kindOf(dated[i].credentialType)}{dated[i].certificateNumber && `, no. ${dated[i].certificateNumber}`}, {dated[i].candidateEmail}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!all && (blocked ? report.problems : ready).length > FIRST && (
            <button type="button" onClick={() => setAll(true)} className={s.link}>Show all {(blocked ? report.problems : ready).length}</button>
          )}
          {!blocked && ready.length > 0 && (
            <div className={s.after}>
              <button type="button" onClick={() => setAsking(true)} className={s.button}>Issue {count(ready.length, "degree")}</button>
            </div>
          )}
        </section>
      )}

      {asking && file && (
        <Ask title={`Record ${count(ready.length, "degree")}?`} action="Record them" onClose={() => setAsking(false)}
          onConfirm={async () => {
            const { issued: added } = await send(apiFetch, "POST", "/issuer/credentials/bulk", { rows: payload(file) });
            setAsking(false); // the page below replaces this one, so the dialog never reports closing
            setDone(added);
            window.scrollTo({ top: 0 });
          }}>
          They go onto your record as confirmed, and we email each graduate. An entry can be withdrawn, but never edited.
        </Ask>
      )}
    </Page>
  );
}
