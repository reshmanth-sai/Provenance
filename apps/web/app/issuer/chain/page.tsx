"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Empty, Mark, Notice, Page, Status, Waiting, s, useLoad, type Tone } from "../../../components/register";

interface Entry {
  id: string;
  position: number;
  eventType: string;
  credentialId: string;
  contentHash: string;
  prevHash: string | null;
  createdAt: string;
  result: string;
  canonicalData: { credentialTitle?: string } | null;
}
interface Chain { chainValid: boolean; totalEvents: number; events: Entry[] }

const DONE: Record<string, string> = { issued: "Issued", verified: "Confirmed", revoked: "Withdrawn", rejected: "Turned down" };
const RESULT: Record<string, [Tone, string]> = { valid: ["good", "Unchanged"], modified: ["bad", "Changed"], depends_on_invalid: ["bad", "Follows a changed entry"], rewritten: ["bad", "Doesn’t match the checkpoint"] };
const PAGE = 20;

export default function RecordPage() {
  const { data, error, reload } = useLoad<Chain>("/issuer/chain-audit", "issuer_staff");
  const [shown, setShown] = useState(PAGE);
  const [checking, setChecking] = useState(false);

  // A withdrawal names only the credential, so its title comes from the entry that created it.
  const titles = new Map(data?.events.filter((e) => e.canonicalData?.credentialTitle).map((e) => [e.credentialId, e.canonicalData!.credentialTitle]));
  const newest = data ? [...data.events].reverse() : [];
  const recheck = async () => { setChecking(true); await reload(); setChecking(false); };

  return (
    <Page title="Your record" lede="Every degree you issued, confirmed or withdrew, in order. Each seal depends on the one before it, so changing an old entry breaks every seal after it."
      actions={<button type="button" onClick={recheck} disabled={checking} className={s.plain}>{checking ? "Checking…" : "Check it again"}</button>}>
      {!data || error ? <Waiting error={error} retry={reload} /> : newest.length === 0 && data.chainValid ? (
        <Empty title="Your record is empty."><p>The first degree you issue or confirm becomes entry 1.</p></Empty>
      ) : (
        <>
          <Notice tone={data.chainValid ? "plain" : "bad"}>
            {data.chainValid
              ? <><b>{data.totalEvents === 1 ? "The one entry matches." : `All ${data.totalEvents} entries match.`}</b>Each one still gives the same fingerprint as the day it was recorded.</>
              : <><b>Something in this record was changed.</b>Compare the entries marked in red below with your own files. If none are marked, the newest entries were deleted. Tell the Provenance administrator before relying on it.</>}
          </Notice>
          <ul className={s.rows}>
            {newest.slice(0, shown).map((e) => {
              const [tone, label] = RESULT[e.result] ?? ["plain", e.result];
              return (
                <li key={e.id} className={s.entry}>
                  <Mark hash={e.contentHash} bad={e.result !== "valid"} />
                  <div className={s.what}>
                    <strong>{titles.get(e.credentialId) ?? "Untitled degree"}</strong>
                    <p>Entry {e.position}. {DONE[e.eventType] ?? e.eventType} {new Date(e.createdAt).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" })}. <Link href={`/verify/${e.credentialId}`}>Check page</Link></p>
                    <details>
                      <summary>Fingerprints</summary>
                      <p className={s.mono}>This entry: {e.contentHash}</p>
                      <p className={s.mono}>The one before: {e.prevHash ?? "none, this is the first"}</p>
                    </details>
                  </div>
                  <Status tone={tone}>{label}</Status>
                </li>
              );
            })}
          </ul>
          {shown < newest.length && <button type="button" onClick={() => setShown(shown + PAGE)} className={s.plain} style={{ marginTop: 24 }}>Show earlier entries</button>}
        </>
      )}
    </Page>
  );
}
