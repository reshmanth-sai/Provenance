"use client";

import { useEffect, useState } from "react";
import { cheat, type Step } from "../../lib/cheat";
import { useT } from "../Language";
import kit from "../register/register.module.css";
import styles from "./home.module.css";

const STEPS = [
  ["nothing", "Leave it alone", "Westmere University recorded a degree from 2024."],
  ["page", "Change the page", "It now says 2023. Our record still says 2024."],
  ["entry", "Change our record too", "Now the page and the record agree."],
  ["summary", "Change the public summary too", "Now the summary includes the false record."],
  ["signature", "Sign the false summary", "We hold the institution’s key, so we could."],
] as const satisfies ReadonlyArray<readonly [Step, string, string]>;
const ROWS = [
  ["details", "The page matches the record"],
  ["included", "The record is in the public summary"],
  ["signed", "The signature on the summary fits"],
  ["saved", "It’s the summary other people saved"],
] as const;
type Result = Awaited<ReturnType<typeof cheat>>;

function verdict(r: Result) {
  if (r.details === "bad") return ["bad", "Caught.", "The page and the record have different fingerprints."] as const;
  if (r.included === "bad") return ["bad", "Caught.", "The false record was never in the summary."] as const;
  if (r.signed === "bad") return ["bad", "Caught.", "The signature was made for different words."] as const;
  if ([r.details, r.included, r.signed].includes("unknown")) return ["plain", "Your browser couldn’t run every check.", "Some older browsers can’t. That says nothing about the degree."] as const;
  if (r.saved === "bad") return ["bad", "Your browser alone can’t catch this one.", "A saved copy can. Summaries are public, so anyone can keep them. And a false one can’t get an old date, because an outside service signs the time."] as const;
  return ["good", "Everything matches.", "Your browser worked this out just now, from the data on this page."] as const;
}

/** The visitor plays whoever runs the database, and their own browser runs the check page's real checks. */
export default function CheatDemo() {
  const t = useT();
  const [step, setStep] = useState<Step>("nothing");
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let current = true;
    cheat(step)
      .catch((): Result => ({ details: "unknown", included: "unknown", signed: "unknown", saved: "ok" }))
      .then((r) => { if (current) setResult(r); });
    return () => { current = false; };
  }, [step]);

  const [tone, title, text] = result ? verdict(result) : ["plain", "Checking…", null] as const;
  return (
    <div className={styles.cheat}>
      <fieldset>
        <legend>{t("What we do")}</legend>
        {STEPS.map(([id, label, detail]) => (
          <label key={id}>
            <input type="radio" name="cheat" value={id} checked={step === id} onChange={() => setStep(id)} />
            <span><b>{t(label)}</b>{t(detail)}</span>
          </label>
        ))}
      </fieldset>
      <div>
        <div role="status" className={styles.caught} data-tone={tone}><h3>{t(title)}</h3><p>{text && t(text)}</p></div>
        <ul>
          {ROWS.map(([key, label]) => {
            const outcome = result?.[key];
            return (
              <li key={key}>
                {t(label)}
                <span className={kit.status} data-tone={outcome === "ok" ? "good" : outcome === "bad" ? "bad" : "plain"}>
                  {t(outcome === "ok" ? "Yes" : outcome === "bad" ? "No" : outcome ? "Couldn’t check" : "Checking…")}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
