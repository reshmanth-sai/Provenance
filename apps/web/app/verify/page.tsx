import type { Metadata } from "next";
import styles from "../../components/home/home.module.css";
import CheckDesk from "./CheckDesk";

export const metadata: Metadata = {
  title: "Check a degree",
  description: "Paste the link you were sent, or drop in the PDF, and see what the institution’s own record says.",
};

const ANSWERS = [
  ["Confirmed", "The institution checked its own records and stands behind this credential."],
  ["Withdrawn", "The institution confirmed it once and has since cancelled it."],
  ["Waiting", "Someone has asked the institution to confirm it. There’s no answer yet."],
  ["Nobody has confirmed it", "It was uploaded by the person it belongs to. That doesn’t make it fake, but nobody else vouches for it."],
];

export default function CheckPage() {
  return (
    <div className={styles.page}>
      <CheckDesk />
      <section className={styles.band}>
        <h2>What the answer means.</h2>
        <div className={styles.limits}>
          {ANSWERS.map(([title, text]) => <div key={title}><h3>{title}</h3><p>{text}</p></div>)}
        </div>
      </section>
    </div>
  );
}
