"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "../../../context/AuthContext";
import { send } from "../../../lib/passkey";
import { cleanPhoto } from "../../../lib/photo";
import { Field, KINDS, Notice, Page, s } from "../../../components/register";
import Checks, { type Check } from "../../../components/register/Checks";

interface LockerDocument { name: string; uri: string; issuer: string }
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
  const [canRead, setCanRead] = useState(false);
  const [reading, setReading] = useState(false);
  const [read, setRead] = useState<string | null>(null);
  const [canFetch, setCanFetch] = useState(false);
  const [locker, setLocker] = useState<{ documents: LockerDocument[]; ticket: string } | null>(null);
  const [fetching, setFetching] = useState(false);
  const [receipt, setReceipt] = useState<string | null>(null);
  const returned = useRef(false);
  const [answer, setAnswer] = useState<"sent" | "saved" | null>(null);

  useEffect(() => {
    if (!isLoading && !user) router.push("/login");
  }, [user, isLoading, router]);

  const userId = user?.id;
  useEffect(() => {
    // Only decides whether to offer it, so a failure just leaves the form as it is.
    if (!userId) return;
    send(apiFetch, "GET", "/documents/read").then((r) => setCanRead(r.available)).catch(() => {});
    send(apiFetch, "GET", "/documents/digilocker").then((r) => setCanFetch(r.available)).catch(() => {});

    // Back from DigiLocker. The code works once, so take it out of the address before using it.
    const back = new URLSearchParams(window.location.search);
    const [code, state] = [back.get("code"), back.get("state")];
    if (returned.current || !state) return;
    returned.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    if (!code) return setError("DigiLocker didn’t share anything. Try again, or upload the file yourself.");
    setFetching(true);
    send(apiFetch, "POST", "/documents/digilocker/list", { code, state }).then(setLocker).catch((e) => setError((e as Error).message)).finally(() => setFetching(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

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
    if (receipt) form.append("digilockerReceipt", receipt);
    try {
      setResult(await send(apiFetch, "POST", "/documents/self-upload", form));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      window.scrollTo({ top: 0 }); // the result or error appears above the long form
    }
  };

  const choose = (next: File | null) => {
    setFile(next);
    setRead(null);
    setReceipt(null);
  };

  const openLocker = async () => {
    setFetching(true);
    setError(null);
    try {
      window.location.assign((await send(apiFetch, "POST", "/documents/digilocker/start")).link);
    } catch (err) {
      setError((err as Error).message);
      setFetching(false);
    }
  };

  const take = async ({ uri }: LockerDocument) => {
    setFetching(true);
    setError(null);
    try {
      const got = await send(apiFetch, "POST", "/documents/digilocker/file", { ticket: locker!.ticket, uri });
      const bytes = Uint8Array.from(atob(got.file), (c) => c.charCodeAt(0));
      choose(new File([bytes], `${got.title}.${got.mime.split("/")[1]}`, { type: got.mime }));
      setReceipt(got.receipt);
      setInstitution(got.issuer);
      setTitle(got.title);
      setLocker(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setFetching(false);
    }
  };

  const fillIn = async () => {
    if (!file) return;
    setReading(true);
    setRead(null);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    try {
      const found = await send(apiFetch, "POST", "/documents/read", form);
      if (found.institution) setInstitution(found.institution);
      if (found.title) setTitle(found.title);
      if (found.kind) setKind(found.kind);
      if (found.date) setIssueDate(found.date);
      if (found.number) setNumber(found.number);
      const missing = [["institution", "who awarded it"], ["title", "what it’s called"], ["date", "the date"]].filter(([key]) => !found[key]).map(([, label]) => label);
      setRead(missing.length === 3 ? "It couldn’t find any details. Please fill them in yourself."
        : `Filled in. Compare each line with your document, because it can misread.${missing.length ? ` It couldn’t find ${missing.join(" or ")}.` : ""}`);
    } catch (err) {
      setRead((err as Error).message);
    } finally {
      setReading(false);
    }
  };

  const takePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const photo = e.target.files?.[0];
    if (!photo) return;
    setError(null);
    await cleanPhoto(photo).then(choose, () => setError("This photo couldn’t be read. Try again, or choose a file."));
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
      {(canFetch || locker || fetching) && (
        <section className={s.reader} aria-labelledby="locker-title">
          <h2 id="locker-title">From DigiLocker</h2>
          {locker ? (
            <>
              <p role="status" className={s.soft}>{locker.documents.length ? "Choose one. We don’t list Aadhaar, PAN or driving papers." : "There is no degree or certificate we can use in what you shared."}</p>
              {locker.documents.length > 0 && (
                <ul className={s.rows}>
                  {locker.documents.map((d) => (
                    <li key={d.uri}>
                      <div className={s.what}><strong>{d.name}</strong><p>{d.issuer}</p></div>
                      <button type="button" onClick={() => take(d)} disabled={fetching} className={s.plain}>Use this<span className="sr-only">: {d.name}</span></button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : receipt ? <p role="status" className={s.soft}>{file?.name} is in the form below. Check the details, then save it. We’ve signed out of DigiLocker.</p> : (
            <>
              <button type="button" onClick={openLocker} disabled={fetching} aria-describedby="locker-hint" className={s.plain}>{fetching ? "Opening DigiLocker…" : "Get it from DigiLocker"}</button>
              <p id="locker-hint" className={s.soft}>Optional. You choose there what to share. We take only the document you pick, and your institution still has to confirm it.</p>
            </>
          )}
        </section>
      )}
      <form onSubmit={upload} className={s.form}>
        <div className={s.field}>
          <label htmlFor="documentFile">The document</label>
          <div className={s.drop} data-over={over} onDragEnter={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
            <b>{file ? file.name : "Choose a file, or drop it here"}</b>
            <span className={s.soft}>{file ? "Choose again to replace it" : "PDF, PNG or JPEG, up to 10 MB"}</span>
            <input id="documentFile" name="documentFile" type="file" accept=".pdf,.png,.jpg,.jpeg" required={!file} onChange={(e) => choose(e.target.files?.[0] ?? null)} />
          </div>
          <div className={`${s.plain} ${s.photo}`}>
            Take a photo
            <input type="file" accept="image/*" capture="environment" aria-label="Take a photo of the document" onChange={takePhoto} />
          </div>
        </div>
        {canRead && file && (
          <div className={s.reader}>
            <button type="button" onClick={fillIn} disabled={reading || busy} aria-describedby="reader-hint" className={s.plain}>{reading ? "Reading…" : "Fill in the form from this file"}</button>
            <p id="reader-hint" className={s.soft}>Optional. This sends the file to Google’s Gemini, which reads it for you. It isn’t a check, and we don’t keep its answer.</p>
            <p role="status">{read}</p>
          </div>
        )}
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
        <Field id="certificateNumber" label="Certificate number or badge link (optional)" hint="As printed on the document, or the link to your badge on Credly or Accredible.">
          <input maxLength={200} autoComplete="off" value={number} onChange={(e) => setNumber(e.target.value)} />
        </Field>
        <p className={s.soft}>If you give a Credly or Accredible link, we look the badge up there and compare the name. For Coursera, we may use a code from your document.</p>
        <button type="submit" disabled={busy} className={s.button}>{busy ? "Uploading…" : "Save and check the file"}</button>
      </form>
    </Page>
  );
}
