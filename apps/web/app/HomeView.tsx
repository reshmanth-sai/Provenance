import Link from "next/link";
import ForgeStory from "../components/home/ForgeStory";
import ChainDemo from "../components/home/ChainDemo";
import CheatDemo from "../components/home/CheatDemo";
import CheckForm from "../components/CheckForm";
import styles from "../components/home/home.module.css";
import type PAGES from "../lib/hi/pages";
import type { T } from "../lib/words";

const SOURCE = "https://github.com/reshmanth-sai/Provenance";

const LIMITS = [
  ["That the university is any good.", "We check that it controls its web address, and an administrator approves it. We don’t rank it."],
  ["That a scan is genuine.", "Software can point out things that look odd. Only a member of the institution’s staff can confirm a degree."],
  ["That an unconfirmed degree is fake.", "It means nobody has confirmed it yet. Plenty of real ones start that way."],
  ["That it was true to begin with.", "If staff confirm a false degree, or we write one with the keys we hold, every check will agree with it. The maths shows what changed since, not whether it was right on the day."],
] as const;

const DECISIONS = [
  ["The queue is a table.", "Workers claim document checks straight from Postgres with SKIP LOCKED. A separate queue would have kept a sleeping database awake all day."],
  ["A stolen password can’t approve a degree.", "Staff also need a passkey, which only works on the real site. Recovery codes work once and are stored hashed."],
  ["A university has to prove its address.", "It publishes a code in its own DNS. Claiming a famous name first doesn’t reserve it."],
  ["The database won’t let history go.", "Closing an account can’t sweep away the chain entries it made. Postgres refuses."],
  ["The seals are real SHA-256.", "Your browser works them out as you type. They are a picture of the fingerprint; an actual check compares the words."],
] as const;

export default function HomeView({ t }: { t: T<keyof typeof PAGES> }) {
  return (
    <div className={styles.page}>
      <ForgeStory />

      <section className={styles.band}>
        <div className={styles.split}>
          <h2>{t("Rewrite one, and everything after it breaks.")}</h2>
          <p>{t("Each entry’s seal is drawn from its own words and the seal before it. So an old degree can’t be edited quietly: the change shows in every entry after it. Pick one and try.")}</p>
        </div>
        <ChainDemo />
      </section>

      <section className={`${styles.band} ${styles.tint}`}>
        <div className={styles.split}>
          <h2>{t("Now suppose we’re the ones lying.")}</h2>
          <p>{t("We run the database, so don’t take our word for it. Cover our tracks one step at a time. Your browser runs the same first three checks on every check page.")}</p>
        </div>
        <CheatDemo />
        <p className={styles.doors}><Link href={t.to("/how-it-works")}>{t("How a check works")}</Link><Link href={t.to("/verify/example")}>{t("See a finished check")}</Link></p>
      </section>

      <section className={styles.band}>
        <h2>{t("What a seal can’t tell you.")}</h2>
        <div className={styles.limits}>
          {LIMITS.map(([title, text]) => <div key={title}><h3>{t(title)}</h3><p>{t(text)}</p></div>)}
        </div>
      </section>

      <section className={`${styles.band} ${styles.tint}`}>
        <div className={styles.under}>
          <div>
            <h2>{t("Under the paper.")}</h2>
            <p>{t("Provenance is open source. These are the decisions worth arguing about.")}</p>
            <a className={styles.button} href={SOURCE}>{t("Read the source")}</a>
          </div>
          <dl>
            {DECISIONS.map(([title, text]) => <div key={title}><dt>{t(title)}</dt><dd>{t(text)}</dd></div>)}
          </dl>
        </div>
      </section>

      <section className={`${styles.band} ${styles.deep}`}>
        <div className={styles.split}>
          <h2>{t("Has someone sent you a degree?")}</h2>
          <div>
            <CheckForm />
            <p className={styles.doors}>
              <Link href={t.to("/verify/example")}>{t("See a finished check")}</Link>
              <Link href={t.to("/register")}>{t("Add your own degree")}</Link>
              <Link href={t.to("/register/institution")}>{t("Register an institution")}</Link>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
