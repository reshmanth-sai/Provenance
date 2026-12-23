"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "../../../context/AuthContext";
import { send } from "../../../lib/passkey";
import { cleanPhoto } from "../../../lib/photo";
import { Field, KINDS, Notice, Page, s } from "../../../components/register";
import Checks, { type Check } from "../../../components/register/Checks";

interface Upload {
  document: { id: string; analysisStatus: "queued" | "processing" | "done" | "failed" };
  analyses: Check[];
}

export default function CandidateUploadPage() {
  const { user, isLoading, apiFetch } = useAuth();
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [institution, setInstitution] = useState("");
  const [kind, setKind] = useState("degree");
  const [title, setTitle] = useState("");
  const [issueDate, setIssueDate] = useState("");
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Upload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<"sent" | "saved" | null>(null);

  useEffect(() => {
    if (!isLoading && !user) router.push("/login");
  }, [user, isLoading, router]);

  // The checks run on the server in the background; ask for the result until there is one.
  const documentId = result?.document.id;
  const status = result?.document.analysisStatus;
  const checking = status === "queued" || status === "processing";
  useEffect(() => {
    if (!documentId || !checking) return;
    const timer = setInterval(async () => {
      try {
        setResult(await send(apiFetch, "GET", `/documents/${documentId}`));
      } catch {
        // Offline for a moment: the next tick tries again.
      }
    }, 1500);
    return () => clearInterval(timer);
    // apiFetch is a new function on every render; restarting the timer for it would only delay the check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId, checking]);

  const upload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return setError("Choose a file first.");
    setError(null);
    setBusy(true);
    const form = new FormData();
    form.append("file", file);
    form.append("claimedIssuerName", institution.trim());
    form.append("credentialType", kind);
    form.append("credentialTitle", title.trim());
    if (issueDate) form.append("issueDate", issueDate);
    if (number.trim()) form.append("certificateNumber", number.trim());
    try {
      setResult(await send(apiFetch, "POST", "/documents/self-upload", form));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      window.scrollTo({ top: 0 }); // the result or error appears above the long form
    }
  };

  const takePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const photo = e.target.files?.[0];
    if (!photo) return;
    setError(null);
    await cleanPhoto(photo).then(setFile, () => setError("This photo couldn’t be read. Try again, or choose a file."));
  };

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      const json = await send(apiFetch, "POST", `/documents/${documentId}/request-verification`);
      setAnswer(json.institutionInvite ? "saved" : "sent");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || !user) return null;
  const who = institution.trim() || "the institution";

  if (result) {
    const odd = result.analyses.filter((c) => c.severity === "review_recommended").length;
    const summary = checking ? ["Checking the file…", "It’s saved. This usually takes a few seconds, and you can leave the page."]
      : status === "failed" ? ["The automatic checks couldn’t run.", `Your file is saved and you can still ask ${who} to confirm it. They will see that it wasn’t checked.`]
      : odd ? [`${odd} ${odd === 1 ? "thing" : "things"} to look at.`, "Real documents get flagged too. The reviewer will see the same notes."]
      : ["Nothing odd found.", "That doesn’t confirm the degree. It only means the file raised no questions."];
    return (
      <Page title="Your file is saved." lede={`The last step is ${who}. Only they can confirm it.`} narrow>
        {error && <Notice tone="bad">{error}</Notice>}
        <Notice><b>{summary[0]}</b>{summary[1]}</Notice>
        {answer ? (
          <Notice>
            {answer === "sent" ? <><b>Sent to {who}.</b>You’ll see their answer on your degrees page.</>
              : <><b>{who} is not on Provenance yet.</b>No one has been contacted. Your request is saved until they join.</>}
          </Notice>
        ) : (
          <div className={s.actions}>
            <button type="button" onClick={ask} disabled={checking || busy} className={s.button}>{busy ? "Sending…" : "Ask them to confirm"}</button>
            <Link href="/dashboard" className={s.plain}>Do it later</Link>
          </div>
        )}
        {answer && <Link href="/dashboard" className={s.button}>Back to your degrees</Link>}
        {status === "done" && (
          <section className={s.section}>
            <h2>What the checks noticed</h2>
            <Checks checks={result.analyses} />
          </section>
        )}
      </Page>
    );
  }

  return (
    <Page title="Add a degree" lede="A photo or PDF is enough. We look for signs of editing, then you ask the institution to confirm it." narrow>
      {error && <Notice tone="bad">{error}</Notice>}
      <form onSubmit={upload} className={s.form}>
        <div className={s.field}>
          <label htmlFor="documentFile">The document</label>
          <div className={s.drop} data-over={over} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
            <b>{file ? file.name : "Choose a file, or drop it here"}</b>
            <span className={s.soft}>{file ? "Choose again to replace it" : "PDF, PNG or JPEG, up to 10 MB"}</span>
            <input id="documentFile" name="documentFile" type="file" accept=".pdf,.png,.jpg,.jpeg" required={!file} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <div className={`${s.plain} ${s.photo}`}>
            Take a photo
            <input type="file" accept="image/*" capture="environment" aria-label="Take a photo of the document" onChange={takePhoto} />
          </div>
        </div>
        <Field id="claimedIssuerName" label="Who awarded it?" hint="Use the full official name, so we can match it.">
          <input required maxLength={200} value={institution} onChange={(e) => setInstitution(e.target.value)} />
        </Field>
        <Field id="credentialTitle" label="What is it called?" hint="As printed, for example Bachelor of Science in Physics.">
          <input required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className={s.pair}>
          <Field id="credentialType" label="Kind">
            <select value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </Field>
          <Field id="issueDate" label="Date awarded (optional)">
            <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
          </Field>
        </div>
        <Field id="certificateNumber" label="Certificate number (optional)" hint="If the document carries one.">
          <input maxLength={100} autoComplete="off" value={number} onChange={(e) => setNumber(e.target.value)} />
        </Field>
        <p className={s.soft}>If the issuer has a public lookup page, such as Coursera’s, we may use a code from your document to look it up there.</p>
        <button type="submit" disabled={busy} className={s.button}>{busy ? "Uploading…" : "Save and check the file"}</button>
      </form>
    </Page>
  );
}
