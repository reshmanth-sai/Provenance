"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import DocumentViewer, { type ViewerDocument } from "../../../../components/DocumentViewer";
import Seal from "../../../../components/Seal";
import { Ask, Empty, KINDS, Notice, Page, Waiting, day, issued, s, useLoad } from "../../../../components/register";
import Checks, { type Check } from "../../../../components/register/Checks";
import { useAuth } from "../../../../context/AuthContext";
import { send } from "../../../../lib/passkey";

interface Request {
  id: string;
  status: "pending" | "approved" | "rejected";
  requestedAt: string;
  resolvedAt: string | null;
  rejectionReason: string | null;
  credential: {
    id: string;
    status: string;
    credentialType: string;
    credentialTitle: string;
    issueDate: string | null;
    certificateNumber: string | null;
    holderName: string | null;
    document?: ViewerDocument & { analysisStatus: string; analyses: Check[] };
  };
  candidate: { email: string; profile?: { name: string; publicUsername: string } | null };
}

export default function ReviewPage() {
  const id = useParams().id as string;
  const { apiFetch } = useAuth();
  const { data, error, reload } = useLoad<{ verificationRequest: Request }>(`/issuer/verification-requests/${id}`, "issuer_staff");
  const [asking, setAsking] = useState<"approve" | "reject" | null>(null);
  const [seal, setSeal] = useState<string | null>(null);

  const request = data?.verificationRequest;
  const approved = request?.status === "approved" ? request.credential.id : null;
  useEffect(() => {
    // Decoration for a decision already recorded, so a failure only means no picture.
    if (approved) send(apiFetch, "GET", `/verify/${approved}`).then((r) => setSeal(r.integrity?.fingerprint ?? null)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approved]);

  if (!request || error) {
    return error?.status === 404 ? (
      <Page title="We can’t find that request."><Empty title="It may belong to another institution."><Link href="/issuer/queue" className={s.plain}>Back to requests</Link></Empty></Page>
    ) : <Page title="Request"><Waiting error={error} retry={reload} /></Page>;
  }

  const { credential, candidate, status } = request;
  const name = candidate.profile?.name ?? candidate.email;
  const doc = credential.document;
  const decide = (path: string, body?: unknown) => async () => {
    await send(apiFetch, "POST", `/issuer/verification-requests/${id}/${path}`, body);
    await reload();
  };

  return (
    <Page title={credential.credentialTitle} lede={status === "pending" ? `Did you award this to ${name}?` : `Requested by ${name}.`}
      actions={<Link href="/issuer/queue" className={s.link}>All requests</Link>}>
      <div className={s.review}>
        <DocumentViewer requestId={id} document={doc} />

        <div>
          {status === "approved" && (
            <>
              {seal && <div className={s.sealed}><Seal hash={seal} bad={credential.status === "revoked"} drawIn /></div>}
              <Notice>
                <b>{credential.status === "revoked" ? "Confirmed, and later withdrawn." : `You confirmed this${request.resolvedAt ? ` on ${day(request.resolvedAt)}` : ""}.`}</b>
                It has its own entry in your record. <Link href={`/verify/${credential.id}`}>See what others see</Link>
              </Notice>
            </>
          )}
          {status === "rejected" && (
            <Notice>
              <b>You turned this down{request.resolvedAt ? ` on ${day(request.resolvedAt)}` : ""}.</b>
              {request.rejectionReason && `Reason given to ${name}: ${request.rejectionReason}`}
            </Notice>
          )}

          <dl className={s.facts}>
            {credential.holderName && <div><dt>Name on your records</dt><dd>{credential.holderName}</dd></div>}
            <div><dt>{credential.holderName ? "Name they use here" : "Name they gave"}</dt><dd>{candidate.profile ? <Link href={`/u/${candidate.profile.publicUsername}`} target="_blank">{name}</Link> : name}</dd></div>
            <div><dt>Email</dt><dd>{candidate.email}</dd></div>
            <div><dt>Kind</dt><dd>{KINDS.find(([v]) => v === credential.credentialType)?.[1] ?? credential.credentialType}</dd></div>
            <div><dt>Awarded</dt><dd>{credential.issueDate ? issued(credential.issueDate) : "Not given"}</dd></div>
            <div><dt>Number</dt><dd>{credential.certificateNumber ?? "Not given"}</dd></div>
          </dl>

          {status === "pending" && (
            <div className={s.actions} style={{ marginTop: 24 }}>
              <button type="button" onClick={() => setAsking("approve")} className={s.button}>Yes, confirm it</button>
              <button type="button" onClick={() => setAsking("reject")} className={s.danger}>Turn it down</button>
            </div>
          )}

          <section className={s.section}>
            <h2>What the checks noticed</h2>
            {doc && doc.analysisStatus !== "done"
              ? <Notice><b>The automatic checks did not run on this file.</b>That does not mean it is clean.</Notice>
              : <Checks checks={doc?.analyses ?? []} />}
          </section>
        </div>
      </div>

      {asking === "approve" && (
        <Ask title="Confirm this degree?" action="Confirm it" reason="Name on your records" suggest={candidate.profile?.name}
          hint="They typed this name themselves. Check it against your own records and correct it if you need to."
          onConfirm={(holderName) => decide("approve", { holderName })()} onClose={() => setAsking(null)}>
          This adds a permanent entry to your record saying you awarded {credential.credentialTitle} to the person named below. You can withdraw it later, but both entries stay.
        </Ask>
      )}
      {asking === "reject" && (
        <Ask title="Turn this down?" action="Turn it down" danger reason="Reason" onClose={() => setAsking(null)}
          onConfirm={(rejectionReason) => decide("reject", { rejectionReason })()}>
          {name} will see your reason and can ask again.
        </Ask>
      )}
    </Page>
  );
}
