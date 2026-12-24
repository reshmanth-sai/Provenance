import type { Metadata } from "next";
import Link from "next/link";
import styles from "../../components/home/home.module.css";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Provenance keeps about you, who can see it, how long it stays and what can’t be deleted.",
};

const KEEP = [
  ["Your account", "Your email address and a scrambled form of your password that can’t be turned back. When you signed in. If you turn on notifications, an address for that device."],
  ["What you upload", "The document, and what our checks found in it. Only you and the institution you ask can open it here. It stays at most until you delete your account. If it carries a Coursera code, we send that code to Coursera to look it up."],
  ["Your degrees", "Title, kind, date, certificate number, and the name the institution recorded for you."],
  ["Your public page", "The name, words and photo you put there, and your confirmed degrees. Anyone with its address can open it."],
  ["Checks by companies", "We don’t keep who opened a check page. If a company checks with its own software and has withdrawal alerts on, we keep which degrees it checked for a year. You can see how many companies that is."],
  ["Security events", "Things like a wrong password or too many requests, with the network address and browser they came from, and for a failed sign-in the email address typed. We use them to spot misuse, and they stay after an account is deleted."],
];

const LIMITS = [
  ["The record is permanent.", "Each entry is locked to the next, so one can’t be removed without breaking the rest. An entry holds the degree’s title, kind, date and certificate number, the institution’s note and an account number. It never holds your name, only a code made from it that is useless once your name is erased."],
  ["Check pages outlive accounts.", "If you delete your account, a recorded degree still has a check page. It has no name on it and nothing that leads to your other degrees."],
  ["Downloads are out of reach.", "We can’t change a certificate you’ve downloaded or sent to someone."],
];

export default function PrivacyPage() {
  return (
    <div className={styles.page}>
      <p id="deleted" role="status" className={styles.deleted}>Your account is deleted. We’ve sent you an email to confirm it.</p>
      <header className={styles.opening}>
        <h1>What we know about you.</h1>
        <p>As little as a check needs. There are no ads and no trackers. One cookie keeps you signed in, and your browser remembers light or dark.</p>
      </header>

      <section className={styles.band}>
        <div className={styles.under}>
          <div>
            <h2>What we keep.</h2>
            <p>If you only check a degree, we ask for nothing.</p>
          </div>
          <dl>{KEEP.map(([title, text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
        </div>
      </section>

      <section className={`${styles.band} ${styles.tint}`}>
        <h2>What can’t be deleted.</h2>
        <div className={styles.limits}>{LIMITS.map(([title, text]) => <div key={title}><h3>{title}</h3><p>{text}</p></div>)}</div>
      </section>

      <section className={`${styles.band} ${styles.deep}`}>
        <div className={styles.split}>
          <h2>Take it, or delete it.</h2>
          <div>
            <p>With a graduate or employer account you can download everything we hold, erase your name, turn off emails or delete the account.</p>
            <p className={styles.doors}><Link href="/dashboard/privacy">Open your privacy settings</Link><Link href="/how-it-works">How the record works</Link></p>
          </div>
        </div>
      </section>
    </div>
  );
}
