"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useT, type Words } from "../../../components/Language";
import styles from "../../../components/home/home.module.css";
import { checkFacts, copyIn, type Fact, type FactsAnswer } from "../../../lib/facts";
import check from "../verify.module.css";

function verdict({ outcome, institution }: FactsAnswer, t: Words): { tone: "good" | "bad" | "plain"; title: string; text: string } {
  const who = institution ?? t("The institution");
  switch (outcome) {
    case "ok":
      return { tone: "good", title: t("{who} confirmed this.", { who }), text: t("The signature is genuine, and it isn’t on today’s list of withdrawn degrees.") };
    case "withdrawn":
      return { tone: "bad", title: t("{who} withdrew this.", { who }), text: t("It was confirmed once. The institution has since cancelled it.") };
    case "status":
      return { tone: "plain", title: t("Signed, but we can’t see today’s answer."), text: t("The signature is genuine. We couldn’t find out whether the degree has been withdrawn since. Try again in a minute.") };
    case "expired":
      return { tone: "plain", title: t("This link has run out."), text: t("Links like this work for 30 days. Ask the person who sent it for a new one.") };
    case "foreign":
      return { tone: "plain", title: t("We can’t vouch for this link."), text: t("No institution that is approved here now signed it.") };
    case "unknown":
      return { tone: "plain", title: t("We couldn’t check the signature."), text: t("Your connection dropped, or this browser is too old for it. This says nothing about the degree. Try again, or use another browser.") };
    default:
      return { tone: "bad", title: t("Don’t rely on this link."), text: t("It was changed or cut short on the way. Ask the person who sent it to copy it again.") };
  }
}

const LABELS = { name: "Name", title: "Credential", kind: "Kind", date: "Awarded", year: "Year" } as const;

/** Every fact that was signed, with a bar over the ones the holder left out. */
function rows({ facts = {}, hidden = 0, institution, institutionId }: FactsAnswer, t: Words) {
  const order: Fact[] = ["name", "title", "kind", "date", "year"];
  const absent = order.filter((f) => !(f in facts));
  // A degree recorded without a date has neither a date nor a year to hide.
  const none = absent.length > hidden ? ["date", "year"] : [];
  // One row for the date is enough, unless only the year is shown.
  const shown = order.filter((f) => !none.includes(f) && (f !== "year" || ("year" in facts && !("date" in facts))));
  const list = shown.map((f) => {
    const value = facts[f];
    return [t(LABELS[f]), value === undefined ? <span key={f} className={check.bar}><span>{t("Left out")}</span></span> : f === "date" ? t.date(value) : f === "kind" ? t(value as "degree") : value] as const;
  });
  list.splice(3, 0, [t("Institution"), <Link key="i" href={`/institutions/${institutionId}`} prefetch={false}>{institution}</Link>]);
  return list;
}

/** Checks a link that shows only some facts. What it carries comes after the #, which browsers never send to a server. */
export default function FactsView() {
  const t = useT();
  const [answer, setAnswer] = useState<FactsAnswer | null>(null);

  useEffect(() => {
    let latest = 0;
    const read = async () => {
      const run = ++latest;
      setAnswer(null);
      const next = await checkFacts(copyIn(window.location.hash), window.location.origin);
      if (run === latest) setAnswer(next);
    };
    read();
    window.addEventListener("hashchange", read); // another link pasted into the same tab
    return () => { latest = -1; window.removeEventListener("hashchange", read); };
  }, []);

  if (!answer) {
    return <div className={styles.page}><section className={check.result}><p role="status">{t("Checking the record…")}</p></section></div>;
  }

  const { tone, title, text } = verdict(answer, t);
  const known = answer.outcome === "ok" || answer.outcome === "withdrawn" || answer.outcome === "status";
  return (
    <div className={styles.page}>
      <section className={check.result}>
        <div className={check.verdict} data-tone={tone}>
          <h1>{title}</h1>
          <p>{text}</p>
          {known && <dl>{rows(answer, t).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
          {known && <p className={check.note}>{answer.facts?.name
            ? t("The institution recorded this name. Check that it matches the person who sent you this.")
            : t("Without a name, this doesn’t say whose degree it is. If you need to know, ask for a link that shows it.")}</p>}
          {!known && <p className={styles.doors}><Link href={t.to("/verify")}>{t("Check another")}</Link></p>}
        </div>
        {known && (
          <div className={check.aside}>
            <h2>{t("What this link does.")}</h2>
            <p>{t("Whoever sent this link chose which facts to show. The institution’s signature covers the ones left out too, so nothing can be swapped or added.")}</p>
            <p>{t("The facts are inside the link. Your browser checked them, and we weren’t told what they say.")}</p>
            <p>{t("Anyone who has the link can open it or pass it on. It works until {date}.", { date: t.date(answer.expires!) })}</p>
          </div>
        )}
      </section>
    </div>
  );
}
