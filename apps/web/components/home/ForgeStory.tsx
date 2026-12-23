"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { motion, useMotionValueEvent, useScroll, useSpring, useTransform } from "framer-motion";
import Seal from "../Seal";
import { sha256 } from "../../lib/seal";
import styles from "./home.module.css";

type Degree = { name: string; degree: string; year: string };
const RECORD: Degree = { name: "Jordan Lee", degree: "Bachelor of Science", year: "2024" };
const LABELS: Record<keyof Degree, string> = { name: "name", degree: "degree", year: "year" };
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
  return (
    <label className={`${styles.line} ${styles[field]}`} data-changed={value !== RECORD[field]}
      style={{ "--n": Math.max(value.length, 6) } as CSSProperties}>
      <span aria-hidden="true">{value || " "}</span>
      <input id={`forge-${field}`} aria-label={`${LABELS[field]} on the certificate`} value={value} maxLength={max}
        autoComplete="off" spellCheck={false} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export default function ForgeStory() {
  const [copy, setCopy] = useState(RECORD);
  const set = (field: keyof Degree) => (v: string) => setCopy((c) => ({ ...c, [field]: v }));
  const changed = (Object.keys(LABELS) as Array<keyof Degree>).filter((k) => copy[k] !== RECORD[k]);
  const forged = changed.length > 0;
  const copyHash = useFingerprint(copy);
  const recordHash = useFingerprint(RECORD);

  return (
    <>
      <section className={styles.hero}>
        <div className={styles.border} aria-hidden="true"><i /><i /><i /><i /></div>
        <div className={styles.certificate}>
          <Seal hash={copyHash} bad={forged} drawIn className={styles.rosette} />
          <p>Westmere University certifies that</p>
          <Line field="name" value={copy.name} max={22} onChange={set("name")} />
          <p>earned the degree of</p>
          <Line field="degree" value={copy.degree} max={28} onChange={set("degree")} />
          <p className={styles.inYear}>in <Line field="year" value={copy.year} max={4} onChange={set("year")} /></p>
          <p className={styles.imprint}>Recorded with Provenance</p>
        </div>
        <a className={styles.maker} href="https://github.com/reshmanth-sai"><span>Designed and built by Reshmanth Sai</span></a>
        <div className={styles.corner}>
          <h1>Try to forge this degree.</h1>
          <p>Click a line and change it. The seal is drawn from the words, so it changes with them. The university’s copy doesn’t. Provenance keeps that copy, and anyone can check against it.</p>
        </div>
        <div className={styles.corner}>
          <p className={styles.state} data-forged={forged} role="status">
            {forged
              ? <><b>This no longer matches.</b> You changed the {changed.map((k) => LABELS[k]).join(" and the ")}.</>
              : <><b>This matches the record.</b> Every word is as it was awarded.</>}
          </p>
          <div className={styles.actions}>
            <Link className={styles.button} href="/verify">Check a real one</Link>
            <button type="button" className={styles.quiet} disabled={!forged} onClick={() => setCopy(RECORD)}>Put it back</button>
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
  const scene = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: scene, offset: ["start start", "end end"] });
  const p = useSpring(scrollYProgress, { stiffness: 260, damping: 42, restDelta: 0.0005 });
  const forgery = yours ?? DEFAULT_FORGERY;
  const forgedHash = useFingerprint(forgery);
  const [real, setReal] = useState(false);
  useMotionValueEvent(p, "change", (v) => setReal(v > 0.7));

  const left = useTransform(p, [0.12, 0.45], ["translateX(-54%)", "translateX(0%)"]);
  const right = useTransform(p, [0.12, 0.45], ["translateX(54%)", "translateX(0%)"]);
  const grow = useTransform(p, [0.12, 0.45], ["scale(1)", "scale(1.28)"]);
  const names = useTransform(p, [0.1, 0.2], [1, 0]);
  const one = useTransform(p, [0.2, 0.28], [1, 0]);
  const two = useTransform(p, [0.32, 0.4, 0.62, 0.68], [0, 1, 1, 0]);
  const three = useTransform(p, [0.73, 0.8], [0, 1]);

  return (
    <section ref={scene} className={styles.scene}>
      <div className={styles.stage}>
        <div className={styles.captions}>
          <motion.div style={{ opacity: one }}>
            <h2>{yours ? "Here is your version, and here is theirs." : "Here is a forgery, and here is the record."}</h2>
            <p>On paper you would struggle to tell them apart.</p>
          </motion.div>
          <motion.div style={{ opacity: two }}>
            <h2>Lay one over the other and the lines fight.</h2>
            <p>A single changed letter is enough to do this.</p>
          </motion.div>
          <motion.div style={{ opacity: three }}>
            <h2>The real one lands exactly.</h2>
            <p>That is the whole check: does this say what the university’s record says?</p>
          </motion.div>
        </div>
        <motion.div className={styles.pair} style={{ transform: grow }}>
          <motion.div style={{ transform: right }}><Seal hash={recordHash} /></motion.div>
          <motion.div style={{ transform: left }}><Seal hash={real ? recordHash : forgedHash} bad={!real} /></motion.div>
        </motion.div>
        <motion.div className={styles.names} style={{ opacity: names }}>
          <p><b>{yours ? "Yours" : "Forged"}</b>{forgery.name}, {forgery.degree}, {forgery.year}</p>
          <p><b>On record</b>{RECORD.name}, {RECORD.degree}, {RECORD.year}</p>
        </motion.div>
      </div>
    </section>
  );
}
