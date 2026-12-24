import type { Metadata } from "next";
import Link from "next/link";
import styles from "../../components/home/home.module.css";
import { API_BASE } from "../../lib/config";

export const metadata: Metadata = {
  title: "For employers",
  description: "Check degrees from your own software: send the links candidates gave you, and get an answer for each.",
};

const REQUEST = `curl ${API_BASE.replace(/\/+$/, "")}/v1/checks \\
  -H "Authorization: Bearer $PROVENANCE_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"degrees": ["5b0f6c1e-93d4-4c57-8a2b-7d1e90c4f3a6"]}'`;

const REPLY = `{
  "checkedAt": "2026-12-24T09:30:00.000Z",
  "results": [
    {
      "asked": "5b0f6c1e-93d4-4c57-8a2b-7d1e90c4f3a6",
      "confirmed": true,
      "answer": "confirmed",
      "title": "BSc Computer Science",
      "kind": "degree",
      "year": 2024,
      "name": null,
      "institution": { "name": "Westmere University", "domain": "westmere.example" },
      "checkPage": "https://…/verify/5b0f6c1e-93d4-4c57-8a2b-7d1e90c4f3a6"
    }
  ]
}`;

const ANSWERS = [
  ["confirmed", "The institution confirmed it, and its record is intact. This is the only answer where “confirmed” is true."],
  ["withdrawn", "The institution confirmed it once and has since taken it back."],
  ["turned_down", "The institution was asked and did not confirm it."],
  ["waiting", "The institution has been asked and hasn’t answered yet."],
  ["unconfirmed", "The graduate added it, but no institution has confirmed it."],
  ["not_vouched_for", "It’s marked as confirmed, but no entry in an institution’s record backs that up. Don’t rely on it."],
  ["record_altered", "The institution’s record no longer adds up. Don’t rely on it."],
  ["not_found", "Nothing here has that link or ID. Check that it was copied in full."],
];

const ALERT = `{
  "type": "degree.withdrawn",
  "timestamp": "2027-03-02T14:05:00.000Z",
  "data": {
    "answer": "withdrawn",
    "checkPage": "https://…/verify/5b0f6c1e-93d4-4c57-8a2b-7d1e90c4f3a6"
  }
}`;

const CHECK_ALERT = `import { createHmac, timingSafeEqual } from "node:crypto";

// secret: the whsec_… you copied. body: the exact text you received.
export function isFromProvenance(headers, body, secret) {
  const id = headers["webhook-id"], time = headers["webhook-timestamp"];
  if (Math.abs(Date.now() / 1000 - Number(time)) > 300) return false;
  const key = Buffer.from(secret.replace("whsec_", ""), "base64");
  const expected = Buffer.from("v1," + createHmac("sha256", key)
    .update(id + "." + time + "." + body).digest("base64"));
  const given = Buffer.from(headers["webhook-signature"] ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}`;

const LIMITS = [
  ["You need the link first.", "The candidate gives it to you. You can’t search for a person or list anyone’s degrees."],
  ["The name may be missing.", "It’s there only if the graduate chose to show it. If it’s null, ask whether they can turn it on, so you know the degree is theirs."],
  ["An answer is true when you ask.", "Alerts cover withdrawals only, and one can arrive late or not at all. Check again before you rely on a degree."],
  ["There’s a limit.", "Up to 25 degrees in a request, and 60 requests a minute for each account."],
  ["Alerts need a list.", "With alerts on, we keep which degrees your account checked, for a year after the last check. Turn alerts off and the list is deleted. Graduates can see how many companies keep one with their degree on it, but not which. Without alerts, we don’t keep one."],
  ["The key belongs on your server.", "Anyone who has it can use up your limit. It can’t change a degree or see anything a check page doesn’t show. If it leaks, remove it and create another."],
];

export default function EmployersPage() {
  return (
    <div className={styles.page}>
      <header className={styles.opening}>
        <h1>Check degrees from your own software.</h1>
        <p>Send the links your candidates gave you. Get back what each institution says, in a form your hiring system can read.</p>
      </header>

      <section className={styles.band}>
        <div className={styles.split}>
          <h2>One request.</h2>
          <p>Create a key and send it with a list of links or IDs. The degree in this example is made up.</p>
        </div>
        <pre className={styles.code} tabIndex={0} role="region" aria-label="Example request">{REQUEST}</pre>
        <pre className={styles.code} tabIndex={0} role="region" aria-label="Example reply">{REPLY}</pre>
      </section>

      <section className={`${styles.band} ${styles.tint}`}>
        <div className={styles.under}>
          <div>
            <h2>What each answer means.</h2>
            <p>Every result has one of these. If the check itself fails, you get an error, never a “no”.</p>
          </div>
          <dl>
            {ANSWERS.map(([answer, text]) => <div key={answer}><dt><code>{answer}</code></dt><dd>{text}</dd></div>)}
          </dl>
        </div>
      </section>

      <section id="alerts" className={styles.band}>
        <div className={styles.split}>
          <h2>Hear when a degree is withdrawn.</h2>
          <p>Add an address on your server, and we send it this when a confirmed degree you checked is withdrawn. Answer with any 2xx status. If you don’t, we try six more times over about two days, then email you.</p>
        </div>
        <pre className={styles.code} tabIndex={0} role="region" aria-label="Example alert">{ALERT}</pre>
        <div className={styles.split} style={{ marginTop: 64 }}>
          <h3>Make sure it came from us.</h3>
          <p>Every message is signed with a secret only you and we have. This checks it in Node. Libraries for Standard Webhooks work too. The same message can arrive twice, with the same webhook-id.</p>
        </div>
        <pre className={styles.code} tabIndex={0} role="region" aria-label="Code that checks an alert’s signature">{CHECK_ALERT}</pre>
      </section>

      <section className={`${styles.band} ${styles.tint}`}>
        <h2>Before you build on it.</h2>
        <div className={styles.limits}>
          {LIMITS.map(([title, text]) => <div key={title}><h3>{title}</h3><p>{text}</p></div>)}
        </div>
      </section>

      <section className={`${styles.band} ${styles.deep}`}>
        <div className={styles.split}>
          <h2>Create your first key.</h2>
          <div>
            <Link href="/register/employer" className={styles.button}>Create an account</Link>
            <p className={styles.doors}><Link href="/keys">I have an account</Link><Link href="/verify">Check one degree by hand</Link></p>
          </div>
        </div>
      </section>
    </div>
  );
}
