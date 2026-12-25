"use client";

import React, { useState } from "react";
import { Ask, Empty, Page, Status, Tabs, Waiting, day, s, useLoad, type Tone } from "../../../components/register";
import { useAuth } from "../../../context/AuthContext";
import { send } from "../../../lib/passkey";

interface Institution {
  id: string;
  name: string;
  domain: string;
  status: "pending" | "approved" | "rejected";
  approvedAt: string | null;
  createdAt: string;
  domainVerifiedAt: string | null;
  members?: Array<{ user: { email: string; emailVerifiedAt: string | null } }>;
}

const STATUS: Record<Institution["status"], [Tone, string]> = { pending: ["wait", "Waiting for review"], approved: ["good", "Approved"], rejected: ["bad", "Turned down"] };
const NONE = { pending: "Nobody is waiting.", approved: "None approved yet.", rejected: "None turned down.", all: "No institutions yet." };

export default function AdminInstitutionsPage() {
  const { apiFetch } = useAuth();
  const { data, error, reload } = useLoad<{ institutions: Institution[] }>("/admin/institutions", "platform_admin");
  const [show, setShow] = useState<Institution["status"] | "all">("pending");
  const [asking, setAsking] = useState<{ what: "approve" | "reject"; who: Institution } | null>(null);
  const all = data?.institutions ?? [];
  const list = all.filter((i) => show === "all" || i.status === show);
  const decide = async () => { await send(apiFetch, "POST", `/admin/institutions/${asking!.who.id}/${asking!.what}`); await reload(); };

  return (
    <Page title="Institutions" lede="A proved web address shows who controls the domain. Whether they really are that institution is your call.">
      {!data || error ? <Waiting error={error} retry={reload} /> : (
        <>
          <Tabs label="Show" value={show} onChange={setShow}
            options={[["pending", `Waiting (${all.filter((i) => i.status === "pending").length})`], ["approved", "Approved"], ["rejected", "Turned down"], ["all", `All (${all.length})`]]} />
          {list.length === 0 ? <Empty title={NONE[show]} /> : (
            <ul className={s.rows}>
              {list.map((i) => {
                const [tone, label] = STATUS[i.status];
                return (
                  <li key={i.id}>
                    <div className={s.what}>
                      <strong>{i.name}</strong>
                      <p><a href={`https://${i.domain}`} target="_blank" rel="noreferrer">{i.domain}</a>, {i.domainVerifiedAt ? `control proved on ${day(i.domainVerifiedAt)}` : "control not proved yet"}</p>
                      <p>Applied on {day(i.createdAt)}{i.status === "approved" && i.approvedAt && `, approved on ${day(i.approvedAt)}`}</p>
                      {!!i.members?.length && <p>Staff: {i.members.map((m) => m.user.email + (m.user.emailVerifiedAt ? "" : " (email not confirmed)")).join(", ")}</p>}
                    </div>
                    <Status tone={tone}>{label}</Status>
                    {i.status === "pending" && (
                      <div className={s.actions}>
                        <button type="button" disabled={!i.domainVerifiedAt} onClick={() => setAsking({ what: "approve", who: i })} aria-label={`Approve ${i.name}`} className={s.button}>Approve</button>
                        <button type="button" onClick={() => setAsking({ what: "reject", who: i })} aria-label={`Turn down ${i.name}`} className={s.danger}>Turn down</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {asking?.what === "approve" && (
        <Ask title={`Approve ${asking.who.name}?`} action="Approve" onConfirm={decide} onClose={() => setAsking(null)}>
          Its staff will be able to issue and confirm degrees that the public will trust.
        </Ask>
      )}
      {asking?.what === "reject" && (
        <Ask title={`Turn down ${asking.who.name}?`} action="Turn down" danger onConfirm={decide} onClose={() => setAsking(null)}>
          They will need to apply again, and {asking.who.domain} becomes free for another application.
        </Ask>
      )}
    </Page>
  );
}
