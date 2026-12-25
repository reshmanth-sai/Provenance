"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useT } from "../Language";
import Seal from "../Seal";
import { sha256 } from "../../lib/seal";
import styles from "./home.module.css";

type Degree = { name: string; degree: string; year: string };
const RECORD: Degree = { name: "Jordan Lee", degree: "Bachelor of Science", year: "2024" };
const FIELDS = ["name", "degree", "year"] as const;
const fingerprint = (d: Degree) => sha256(JSON.stringify(["Westmere University", d.name, d.degree, d.year]));

function useFingerprint(d: Degree) {
  const [hash, setHash] = useState<string | null>(null);
  const { name, degree, year } = d;
  useEffect(() => {
    let stale = false;
    fingerprint({ name, degree, year }).then((h) => { if (!stale) setHash(h); }, () => {});
    return () => { stale = true; };
  }, [name, degree, year]);
  return hash;
}

/** Text you can type on in place: the span sizes the box, the input sits on top of it. */
function Line({ field, value, max, onChange }: {
  field: keyof Degree; value: string; max: number; onChange: (v: string) => void;
}) {
  const t = useT();
  return (
    <label className={`${styles.line} ${styles[field]}`} data-changed={value !== RECORD[field]}
      style={{ "--n": Math.max(value.length, 6) } as CSSProperties}>
      <span aria-hidden="true">{value || " "}</span>
      <input id={`forge-${field}`} aria-label={t("{what} on the certificate", { what: t(field) })} value={value} maxLength={max}
        autoComplete="off" spellCheck={false} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export default function ForgeStory() {
  const t = useT();
  const [beforeYear, afterYear] = t("in {year}").split("{year}");
  const [copy, setCopy] = useState(RECORD);
  const set = (field: keyof Degree) => (v: string) => setCopy((c) => ({ ...c, [field]: v }));
  const changed = FIELDS.filter((k) => copy[k] !== RECORD[k]);
  const forged = changed.length > 0;
  const copyHash = useFingerprint(copy);
  const recordHash = useFingerprint(RECORD);

  return (
    <>
      <section className={styles.hero}>
        <div className={styles.border} aria-hidden="true"><i /><i /><i /><i /></div>
        <div className={styles.certificate}>
          <Seal hash={copyHash} bad={forged} drawIn className={styles.rosette} />
          <p>{t("Westmere University certifies that")}</p>
          <Line field="name" value={copy.name} max={22} onChange={set("name")} />
          <p>{t("earned the degree of")}</p>
          <Line field="degree" value={copy.degree} max={28} onChange={set("degree")} />
          <p className={styles.inYear}>{beforeYear}<Line field="year" value={copy.year} max={4} onChange={set("year")} />{afterYear}</p>
          <p className={styles.imprint}>{t("Recorded with Provenance")}</p>
        </div>
        <a className={styles.maker} href="https://github.com/reshmanth-sai"><span>{t("Designed and built by Reshmanth Sai")}</span></a>
        <div className={styles.corner}>
          <h1>{t("Try to forge this degree.")}</h1>
          <p>{t("Click a line and change it. The seal is drawn from the words, so it changes with them. The university’s copy doesn’t. Provenance keeps that copy, and anyone can check against it.")}</p>
        </div>
        <div className={styles.corner}>
          <p className={styles.state} data-forged={forged} role="status">
            {forged
              ? <><b>{t("This no longer matches.")}</b> {t("You changed the {what}.", { what: changed.map((k) => t(k)).join(t(" and the ")) })}</>
              : <><b>{t("This matches the record.")}</b> {t("Every word is as it was awarded.")}</>}
          </p>
          <div className={styles.actions}>
            <Link className={styles.button} href={t.to("/verify")}>{t("Check a real one")}</Link>
            <button type="button" className={styles.quiet} disabled={!forged} onClick={() => setCopy(RECORD)}>{t("Put it back")}</button>
          </div>
        </div>
      </section>
      <Overlay yours={forged ? copy : null} recordHash={recordHash} />
    </>
  );
}

const DEFAULT_FORGERY: Degree = { ...RECORD, degree: "Master of Science" };

/** Two seals slide together as you scroll. The forged one clashes, then the real one lands. */
function Overlay({ yours, recordHash }: { yours: Degree | null; recordHash: string | null }) {
  const t = useT();
  const scene = useRef<HTMLElement>(null);
  const forgery = yours ?? DEFAULT_FORGERY;
  const forgedHash = useFingerprint(forgery);
  const [real, setReal] = useState(false);

  // Writes how far the scene has scrolled, 0 to 1, as --p. The stylesheet does the rest.
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return; // the stylesheet lays it all out at once
    const el = scene.current!;
    let now = -1;
    let frame = 0;
    let last = 0;
    const step = (t: number) => {
      const { top, height } = el.getBoundingClientRect();
      const goal = Math.min(1, Math.max(0, -top / Math.max(1, height - innerHeight)));
      // Eases towards the scroll position, so a mouse wheel's jumps look smooth.
      now = now < 0 ? goal : now + (goal - now) * (1 - Math.exp(-Math.min(t - last, 50) / 70));
      last = t;
      const settled = Math.abs(goal - now) < 0.0005;
      if (settled) now = goal;
      el.style.setProperty("--p", now.toFixed(4));
      setReal(now > 0.7);
      frame = settled ? 0 : requestAnimationFrame(step);
    };
    const wake = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); } };
    wake();
    addEventListener("scroll", wake, { passive: true });
    addEventListener("resize", wake);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("scroll", wake);
      removeEventListener("resize", wake);
    };
  }, []);

  return (
    <section ref={scene} className={styles.scene}>
      <div className={styles.stage}>
        <div className={styles.captions}>
          <div>
            <h2>{t(yours ? "Here is your version, and here is theirs." : "Here is a forgery, and here is the record.")}</h2>
            <p>{t("On paper you would struggle to tell them apart.")}</p>
          </div>
          <div>
            <h2>{t("Lay one over the other and the lines fight.")}</h2>
            <p>{t("A single changed letter is enough to do this.")}</p>
          </div>
          <div>
            <h2>{t("The real one lands exactly.")}</h2>
            <p>{t("That is the whole check: does this say what the university’s record says?")}</p>
          </div>
        </div>
        <div className={styles.pair}>
          <div><Seal hash={recordHash} /></div>
          <div><Seal hash={real ? recordHash : forgedHash} bad={!real} /></div>
        </div>
        <div className={styles.names}>
          <p><b>{t(yours ? "Yours" : "Forged")}</b>{forgery.name}, {forgery.degree}, {forgery.year}</p>
          <p><b>{t("On record")}</b>{RECORD.name}, {RECORD.degree}, {RECORD.year}</p>
        </div>
      </div>
    </section>
  );
}
