"use client";

import React, { useState } from "react";
import { Empty, Page, Status, Tabs, Waiting, s, useLoad, type Tone } from "../../../components/register";

interface Entry {
  id: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  severity: "info" | "warning" | "security_alert";
  ipAddress?: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor?: { email: string } | null;
}
interface Log { auditLogs: Entry[]; pagination: { total: number; page: number; totalPages: number } }

const SEVERITY: Record<Entry["severity"], [Tone, string]> = { info: ["plain", "Routine"], warning: ["wait", "Warning"], security_alert: ["bad", "Alert"] };
const words = (text: string) => { const t = text.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase(); return t[0].toUpperCase() + t.slice(1); };
const show = (v: unknown) => (typeof v === "object" && v !== null ? JSON.stringify(v) : String(v));

export default function AdminAuditLogPage() {
  const [severity, setSeverity] = useState<"" | Entry["severity"]>("");
  const [page, setPage] = useState(1);
  const { data, error, reload } = useLoad<Log>(`/admin/audit-log?page=${page}&limit=20${severity && `&severity=${severity}`}`, "platform_admin");

  return (
    <Page title="Log" lede="Decisions made by staff, and things the system refused or found suspicious. Newest first.">
      <Tabs label="Show" value={severity} onChange={(v) => { setSeverity(v); setPage(1); }}
        options={[["", "Everything"], ["security_alert", "Alerts"], ["warning", "Warnings"], ["info", "Routine"]]} />
      {!data || error ? <Waiting error={error} retry={reload} /> : data.auditLogs.length === 0 ? <Empty title="Nothing logged." /> : (
        <>
          <ul className={`${s.rows} ${s.log}`}>
            {data.auditLogs.map((e) => {
              const [tone, label] = SEVERITY[e.severity] ?? ["plain", e.severity];
              const details = Object.entries(e.metadata ?? {}).filter(([, v]) => v !== null && v !== "");
              return (
                <li key={e.id}>
                  <div className={s.what}>
                    <strong>{words(e.action)}</strong>
                    <p>By {e.actor?.email ?? (e.ipAddress ? `someone not signed in, from ${e.ipAddress}` : "the system")}</p>
                    {(details.length > 0 || e.targetId) && (
                      <details>
                        <summary>Details</summary>
                        <dl className={s.facts}>
                          {e.targetId && <div><dt>{words(e.targetType)}</dt><dd className={s.mono}>{e.targetId}</dd></div>}
                          {details.map(([k, v]) => <div key={k}><dt>{words(k)}</dt><dd className={s.mono}>{show(v)}</dd></div>)}
                        </dl>
                      </details>
                    )}
                  </div>
                  <time dateTime={e.createdAt}>{new Date(e.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>
                  <Status tone={tone}>{label}</Status>
                </li>
              );
            })}
          </ul>
          {data.pagination.totalPages > 1 && (
            <nav aria-label="Log pages" className={s.actions} style={{ marginTop: 24 }}>
              <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={s.plain}>Newer</button>
              <button type="button" disabled={page >= data.pagination.totalPages} onClick={() => setPage(page + 1)} className={s.plain}>Older</button>
              <span className={s.soft} role="status">Page {data.pagination.page} of {data.pagination.totalPages}</span>
            </nav>
          )}
        </>
      )}
    </Page>
  );
}
