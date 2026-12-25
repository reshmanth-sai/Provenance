"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import CheckForm from "../../components/CheckForm";
import { useT, type Words } from "../../components/Language";
import Seal from "../../components/Seal";
import styles from "../../components/home/home.module.css";
import { API_BASE } from "../../lib/config";
import { checkProof } from "../../lib/proof";
import type { FileCopy } from "../../lib/signed-file";
import { verdict, type Result } from "./[id]/Result";
import check from "./verify.module.css";

interface Answer { tone: "good" | "bad" | "plain"; title: string; text: string; copy?: FileCopy; id?: string; fingerprint?: string | null }

const LARGEST = 20 * 1024 * 1024;
const LINK = "Ask the person who sent it for their check page link.";

async function answerFor(file: File, t: Words): Promise<Answer> {
  const none: Answer = {
    tone: "plain", title: t("We can’t tell from this file."),
    text: `${t("There’s no signed copy from Provenance in it. That doesn’t make it fake: scans, photos and PDFs from elsewhere never have one, and saving a PDF again can remove it.")} ${t(LINK)}`,
  };
  if (file.size > LARGEST) return { ...none, text: `${t("It’s larger than 20 MB, and files from Provenance never are.")} ${t(LINK)}` };
  const { readCopy, checkCopy } = await import("../../lib/signed-file"); // about as large as the rest of the page, so only when needed
  const copy = await readCopy(new Uint8Array(await file.arrayBuffer()));
  if (!copy) return none;
  const signature = await checkCopy(copy);
  if (signature === "bad") return { tone: "bad", title: t("Don’t rely on this file."), text: `${t("The details inside it aren’t the ones that were signed.")} ${t(LINK)}` };
  if (signature === "foreign") return { tone: "plain", title: t("We can’t vouch for this file."), text: `${t("It has a signed copy inside, but no institution on Provenance signed it with a key we know.")} ${t(LINK)}` };
  const id = copy.id.split("/").pop()!;
  if (signature === "unknown") return { tone: "plain", title: t("We couldn’t check the signature."), text: t("Your connection dropped, or this browser is too old for it. This says nothing about the degree. Try again, or use another browser.") };

  const known = { copy, id };
  const res = await fetch(`${API_BASE}/verify/${encodeURIComponent(id)}`).catch(() => null);
  if (res?.status === 404) return { ...known, tone: "bad", title: t("This record is gone."), text: t("The file was signed here, but the degree is no longer on Provenance. Contact {who} directly.", { who: copy.issuer.name }) };
  if (!res?.ok) return { ...known, tone: "plain", title: t("Signed, but we can’t see today’s answer."), text: t("The signature is genuine. We couldn’t find out whether the degree has been withdrawn since. Try again in a minute.") };
  const today: Result = await res.json();
  const outcomes = await checkProof(id, today).catch(() => null);
  return { ...known, ...verdict(today, outcomes, t), fingerprint: today.integrity?.fingerprint };
}

/** The top of the check page: a link, a code or a file. A file's answer takes the place of the form. */
export default function CheckDesk() {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const latest = useRef(0);
  const [over, setOver] = useState(false);
  const [message, setMessage] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);

  const read = useCallback(async (file: File | undefined) => {
    if (!file) return;
    const run = ++latest.current;
    setAnswer(null);
    setMessage(t("Reading the file…"));
    const next = await answerFor(file, t).catch(() => null);
    if (run !== latest.current) return;
    setMessage(next ? "" : t("We couldn’t check the file just now. This says nothing about the degree. Try again."));
    setAnswer(next);
  }, [t]);

  useEffect(() => { if (answer) heading.current?.focus(); }, [answer]);

  // The whole window takes the file: a near miss would otherwise make the browser leave this page to open it.
  useEffect(() => {
    const drag = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      setOver(e.type === "dragover");
      if (e.type === "drop") read(e.dataTransfer.files[0]);
    };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    window.addEventListener("dragover", drag);
    window.addEventListener("drop", drag);
    window.addEventListener("dragleave", leave);
    return () => {
      window.removeEventListener("dragover", drag);
      window.removeEventListener("drop", drag);
      window.removeEventListener("dragleave", leave);
    };
  }, [read]);

  const picker = <input ref={input} type="file" hidden accept="application/pdf,application/json,.pdf,.json" onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} />;

  if (answer) {
    const { tone, title, text, copy, id, fingerprint } = answer;
    const facts = copy && [
      [t("Name"), copy.credentialSubject.identifier[0].identityHash],
      [t("Credential"), copy.name],
      [t("Institution"), copy.issuer.name],
      ...(copy.awardedDate ? [[t("Awarded"), t.date(copy.awardedDate)]] : []),
      [t("Signed"), t.date(copy.proof.created)],
    ];
    return (
      <section className={`${check.result} ${over ? check.over : ""}`}>
        {picker}
        <div className={check.verdict} data-tone={tone}>
          <h1 ref={heading} tabIndex={-1}>{title}</h1>
          <p>{text}</p>
          {facts && <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
          {facts && <p className={check.note}>{t("These details were signed. The page you were sent wasn’t, and can be edited, so compare the two.")}</p>}
          <p className={styles.doors}>
            {id && <Link href={t.to(`/verify/${encodeURIComponent(id)}`)}>{t("Open its check page")}</Link>}
            <button type="button" onClick={() => input.current?.click()}>{t("Check another file")}</button>
            <button type="button" onClick={() => setAnswer(null)}>{t("Use a link instead")}</button>
          </p>
        </div>
        {fingerprint && (
          <figure className={check.seal}>
            <Seal hash={fingerprint} bad={tone === "bad"} drawIn />
            <figcaption>{t("This seal is drawn from the record’s fingerprint. It should match the one on the PDF.")}</figcaption>
          </figure>
        )}
      </section>
    );
  }

  return (
    <section className={`${styles.deep} ${check.desk} ${over ? check.over : ""}`}>
      {picker}
      <Seal hash="4f1d8a63b27ce90518d4730fa6c2be917a05e3489b6cf21d50847ea3c9f61b2e" drawIn className={check.behind} />
      <div>
        <h1>{t("Check a degree.")}</h1>
        <p>{t("The answer comes from the institution that awarded it, not from the person who sent it to you.")}</p>
        <CheckForm />
        <button type="button" className={check.file} onClick={() => input.current?.click()}>{t("Choose a PDF")}</button>
        <p className={check.reading}>{t("Or drop one here. It has to be a PDF downloaded from Provenance. Your browser reads it, and it isn’t uploaded.")}</p>
        <p role="status" className={check.reading}>{message}</p>
        <p className={styles.doors}><Link href={t.to("/verify/example")}>{t("See a finished check")}</Link><Link href="/institutions">{t("See who can confirm one")}</Link></p>
      </div>
    </section>
  );
}
