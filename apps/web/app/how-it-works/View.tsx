import Link from "next/link";
import CheckForm from "../../components/CheckForm";
import styles from "../../components/home/home.module.css";
import type PAGES from "../../lib/hi/pages";
import type { T } from "../../lib/words";

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");

const PATH = [
  ["The institution proves its address.", "It publishes a code in the DNS records of its own domain. Then an administrator reviews the application. Until both are done, it can’t confirm anything."],
  ["A person confirms the degree.", "Someone on the institution’s staff, signed in with a passkey, compares it with their own records. Software can flag a document that looks odd, but it never decides."],
  ["The answer goes into a record.", "Each entry has a fingerprint, worked out from its own words and the fingerprint before it. Change an old entry and every later one stops matching."],
  ["The record gets a public summary.", "Within the hour, a short summary of the whole record is signed with the institution’s key and published. An outside service signs the time, so it can’t be backdated."],
  ["Your browser checks it.", "When you open a check page, your own browser works out the fingerprint again, follows it into the summary, and tests the signature. If any of that fails, the page tells you not to rely on it."],
] as const;

const PUBLIC = [
  "The degree’s title, its kind and its year",
  "The institution, and the web address it proved",
  "Whether the degree was confirmed, turned down or withdrawn",
  "The graduate’s name, only if they choose to show it",
  "How many entries the institution’s record has",
] as const;
const PRIVATE = [
  "The document the graduate uploaded",
  "Anyone’s email address",
  "Which member of staff confirmed it",
  "Why a degree was withdrawn or turned down",
  "The recorded name, unless the graduate shows it",
] as const;

const LIMITS = [
  ["We hold the keys.", "Institutions don’t sign on their own machines. We keep their signing keys and sign for them. If we wrote a false entry today, it would look like a real one."],
  ["The checks come from our site.", "Your browser gets the page, the code and the public key from us. That catches altered data and mistakes. To rule us out, use the files below with your own tools."],
  ["Being listed isn’t accreditation.", "It means the institution was approved to confirm degrees here. We don’t judge its courses, and we check its web address once."],
  ["A new entry waits.", "Until the next summary, for up to an hour, only our own check covers it. The page says so."],
  ["Downloads can go out of date.", "A PDF or signed file doesn’t change when a degree is withdrawn. The check page does, and so do tools that read the withdrawal list."],
] as const;

const STANDARDS = [
  ["Open Badges 3.0 and Verifiable Credentials 2.0", "The signed file a graduate downloads. It’s also attached inside the PDF."],
  ["Ed25519 with eddsa-rdfc-2022", "The signature on that file. Each institution has its own key, published as a did:web document."],
  ["Bitstring Status List", "The signed list of withdrawn degrees. Checkers fetch the whole list, so nobody learns which degree they asked about."],
  ["RFC 9162 Merkle trees", "How one entry is proved to be in a summary without showing the others."],
  ["RFC 3161 timestamps", "How an outside service signs the time of each summary. It receives a fingerprint and nothing else."],
  ["WebAuthn passkeys", "What staff and administrators need on top of a password."],
] as const;

const COMMANDS = `# Use the ID at the end of the institution's page address
curl -s ${SITE}/institutions/ID/checkpoints.json > record.json

# The newest summary, and the outside service's signed reply
jq -j '.checkpoints[0].statement' record.json > summary.txt
jq -r '.checkpoints[0].timestamp.reply' record.json | base64 -d > summary.tsr

# When it was signed
openssl ts -reply -in summary.tsr -text

# That these exact words were signed (ca.pem is the service's own certificate)
openssl ts -verify -data summary.txt -in summary.tsr -CAfile ca.pem`;

export default function HowItWorksView({ t }: { t: T<keyof typeof PAGES> }) {
  return (
    <div className={styles.page}>
      <header className={styles.opening}>
        <h1>{t("From the registrar’s desk to your screen.")}</h1>
        <p>{t("What happens to a degree here, who can see it, and where you still have to trust someone.")}</p>
      </header>

      <section className={styles.band}>
        <h2>{t("Five steps.")}</h2>
        <ol className={styles.path}>
          {PATH.map(([title, text]) => <li key={title}><h3>{t(title)}</h3><p>{t(text)}</p></li>)}
        </ol>
        <p className={styles.doors}><Link href={t.to("/verify/example")}>{t("See a finished check")}</Link><Link href={t.to("/institutions")}>{t("See who can confirm a degree")}</Link></p>
      </section>

      <section className={`${styles.band} ${styles.tint}`}>
        <h2>{t("What a check page shows.")}</h2>
        <div className={styles.sides}>
          <div><h3>{t("Anyone with the link sees")}</h3><ul>{PUBLIC.map((line) => <li key={line}>{t(line)}</li>)}</ul></div>
          <div><h3>{t("It never shows")}</h3><ul>{PRIVATE.map((line) => <li key={line}>{t(line)}</li>)}</ul></div>
        </div>
      </section>

      <section className={styles.band}>
        <h2>{t("Where you still have to trust someone.")}</h2>
        <div className={styles.limits}>
          {LIMITS.map(([title, text]) => <div key={title}><h3>{t(title)}</h3><p>{t(text)}</p></div>)}
        </div>
      </section>

      <section className={`${styles.band} ${styles.tint}`}>
        <div className={styles.split}>
          <h2>{t("Check it without us.")}</h2>
          <p>{t("Every institution’s public key, summaries and withdrawal list are plain files. Save them, and compare them later. These commands check when a summary was signed. They need only curl, jq and OpenSSL.")}</p>
        </div>
        <pre className={styles.code} tabIndex={0} role="region" aria-label={t("Commands that check when a summary was signed")}>{COMMANDS}</pre>
      </section>

      <section className={styles.band}>
        <div className={styles.under}>
          <div>
            <h2>{t("Built on open standards.")}</h2>
            <p>{t("So a tool we’ve never heard of can check a degree from here.")}</p>
            <a className={styles.button} href="https://github.com/reshmanth-sai/Provenance">{t("Read the source")}</a>
          </div>
          <dl>
            {STANDARDS.map(([title, text]) => <div key={title}><dt>{t(title)}</dt><dd>{t(text)}</dd></div>)}
          </dl>
        </div>
      </section>

      <section className={`${styles.band} ${styles.deep}`}>
        <div className={styles.split}>
          <h2>{t("Has someone sent you a degree?")}</h2>
          <div><CheckForm /></div>
        </div>
      </section>
    </div>
  );
}
