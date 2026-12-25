"use client";

import { useEffect, useState } from "react";
import { useT } from "../Language";
import Seal from "../Seal";
import { sha256 } from "../../lib/seal";
import styles from "./home.module.css";

const ENTRIES = [
  { name: "Priya Nair", was: "BA History", now: "MA History" },
  { name: "Tom Brandt", was: "BSc Physics", now: "PhD Physics" },
  { name: "Amara Cole", was: "Diploma in Nursing", now: "BSc Nursing" },
  { name: "Leo Marchetti", was: "BEng Civil", now: "MEng Civil" },
  { name: "Jordan Lee", was: "BSc Computing", now: "MSc Computing" },
  { name: "Hana Sato", was: "LLB Law", now: "LLM Law" },
];

/** Each fingerprint covers the one before it, as in the institution's real chain. */
async function chain(altered: number | null) {
  const out: string[] = [];
  for (const [i, e] of ENTRIES.entries()) {
    out.push(await sha256(`${out[i - 1] ?? ""}\n${e.name}\n${i === altered ? e.now : e.was}`));
  }
  return out;
}

export default function ChainDemo() {
  const t = useT();
  const [altered, setAltered] = useState<number | null>(null);
  const [hashes, setHashes] = useState<string[]>([]);

  useEffect(() => {
    let stale = false;
    chain(altered).then((h) => { if (!stale) setHashes(h); }, () => {});
    return () => { stale = true; };
  }, [altered]);

  return (
    <>
      <ol className={styles.chain}>
        {ENTRIES.map((e, i) => {
          const broken = altered !== null && i >= altered;
          const mine = i === altered;
          return (
            <li key={e.name} data-broken={broken}>
              <button type="button" aria-pressed={mine} onClick={() => setAltered(mine ? null : i)}>
                <Seal hash={hashes[i] ?? null} bad={broken} delay={broken ? (i - altered) * 110 : 0} />
                <span>
                  <b>{e.name}</b>
                  <span className={styles.degreeSwap}>{mine ? e.now : e.was}</span>
                  <em>{mine ? t("Undo") : t("Alter this one")}</em>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className={styles.chainState} role="status">
        {altered === null
          ? t("All six entries match what was recorded.")
          : altered === ENTRIES.length - 1
            ? t("You altered the newest entry. It no longer matches what was recorded.")
            : t("You altered entry {n}. It and the {after} after it no longer match what was recorded.", { n: altered + 1, after: ENTRIES.length - 1 - altered })}
      </p>
    </>
  );
}
