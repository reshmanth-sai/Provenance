import styles from "../../components/home/home.module.css";
import type PAGES from "../../lib/hi/pages";
import type { T } from "../../lib/words";
import CheckDesk from "./CheckDesk";

const ANSWERS = [
  ["Confirmed", "The institution checked its own records and stands behind this credential."],
  ["Withdrawn", "The institution confirmed it once and has since cancelled it."],
  ["Waiting", "Someone has asked the institution to confirm it. There’s no answer yet."],
  ["Nobody has confirmed it", "It was uploaded by the person it belongs to. That doesn’t make it fake, but nobody else vouches for it."],
] as const;

export default function CheckView({ t }: { t: T<keyof typeof PAGES> }) {
  return (
    <div className={styles.page}>
      <CheckDesk />
      <section className={styles.band}>
        <h2>{t("What the answer means.")}</h2>
        <div className={styles.limits}>
          {ANSWERS.map(([title, text]) => <div key={title}><h3>{t(title)}</h3><p>{t(text)}</p></div>)}
        </div>
      </section>
    </div>
  );
}
