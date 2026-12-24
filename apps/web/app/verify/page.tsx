import type { Metadata } from "next";
import Link from "next/link";
import CheckForm from "../../components/CheckForm";
import Seal from "../../components/Seal";
import styles from "../../components/home/home.module.css";
import check from "./verify.module.css";

export const metadata: Metadata = {
  title: "Check a degree",
  description: "Paste the link or ID you were sent and see what the institution’s own record says.",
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
      <section className={`${styles.deep} ${check.desk}`}>
        <Seal hash="4f1d8a63b27ce90518d4730fa6c2be917a05e3489b6cf21d50847ea3c9f61b2e" drawIn className={check.behind} />
        <div>
          <h1>Check a degree.</h1>
          <p>The answer comes from the institution that awarded it, not from the person who sent it to you.</p>
          <CheckForm />
          <p className={styles.doors}><Link href="/verify/example">See a finished check</Link><Link href="/institutions">See who can confirm one</Link></p>
        </div>
      </section>
      <section className={styles.band}>
        <h2>What the answer means.</h2>
        <div className={styles.limits}>
          {ANSWERS.map(([title, text]) => <div key={title}><h3>{title}</h3><p>{text}</p></div>)}
        </div>
      </section>
    </div>
  );
}
