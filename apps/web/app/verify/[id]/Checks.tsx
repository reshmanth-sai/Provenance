import type { Outcome, Outcomes, Proof } from "../../../lib/proof";
import { useT } from "../../../components/Language";
import kit from "../../../components/register/register.module.css";
import check from "../verify.module.css";

const BROWSER = {
  ok: ["good", "Checked by your browser"],
  bad: ["bad", "Doesn’t match"],
  unknown: ["plain", "Your browser couldn’t check"],
  waiting: ["plain", "Checking…"],
} as const satisfies Record<Outcome | "waiting", readonly [string, string]>;

/** Says who did each check, because a visitor has to take our word for ours but not for their own browser's. */
export default function Checks({ who, domain, named, entries, proof, outcomes }: {
  who: string; domain: string | null; named: boolean; entries: number; proof: Proof; outcomes: Outcomes | null;
}) {
  const t = useT();
  const { checkpoint } = proof;
  const browser = (step: keyof Outcomes): [string, string] => {
    const [tone, label] = BROWSER[outcomes?.[step] ?? "waiting"];
    return [tone, t(label)];
  };
  const ours: [string, string] = ["plain", t("Checked by Provenance")];
  const covered = checkpoint?.entries ?? 0;

  const steps: Array<[string, string, [string, string]]> = [
    [t("The institution is real"), domain ? t("{who} proved it controls {domain}, and we approved it.", { who, domain }) : t("We approved {who} to confirm degrees here.", { who }), ours],
    [t("These details are the ones on file"), t(named ? "Change one letter of the name, title or year, and the fingerprint and its seal come out different." : "Change one letter of the title or year, and the fingerprint and its seal come out different."), browser("details")],
    ...(checkpoint ? [
      [t("The entry is in a public summary"), t(covered === 1 ? "It is the only entry in the summary made on {date}. The proof shows nothing about anyone else’s." : "It is one of {count} entries in the summary made on {date}. The proof shows nothing about anyone else’s.", { count: t.count(covered), date: t.date(checkpoint.madeAt) }), browser("included")],
      [t("The summary is signed for the institution"), t("The signature fits its public key. We hold the private half for them."), browser("signed")],
      ...(checkpoint.stampedBy ? [[t("The date was confirmed from outside"), t("A separate service signed the summary with the time, so nobody can backdate a rewritten one."), ["plain", t("Signed by {who}", { who: checkpoint.stampedBy })]]] : []),
    ] as Array<[string, string, [string, string]]> : [
      [t("Not in a public summary yet"), t("New entries go into the next one."), ["plain", t("Waiting")]] as [string, string, [string, string]],
    ]),
    [t("Nothing on the record was changed"), t(entries === 1 ? "We went through the one entry and compared it with every summary so far." : "We went through all {count} entries and compared them with every summary so far.", { count: t.count(entries) }), ours],
  ];

  return (
    <section className={check.how}>
      <h2>{t("How we checked")}</h2>
      <ol>
        {steps.map(([title, text, [tone, label]]) => (
          <li key={title}>
            <div><b>{title}</b><p>{text}</p></div>
            <span className={kit.status} data-tone={tone}>{label}</span>
          </li>
        ))}
      </ol>
      <details>
        <summary>{t("See the proof")}</summary>
        {proof.entries.map(({ text, path }, i) => text && (
          <div key={i}>
            <h3>{t(i === 0 ? "The entry" : "The later entry")}</h3>
            <p>{t("Its fingerprint is the SHA-256 of this text. The last line seals the private details.")}</p>
            <pre tabIndex={0}>{text}</pre>
            {path && path.length > 0 && <><h3>{t("From its fingerprint to the root")}</h3><pre tabIndex={0}>{path.join("\n")}</pre></>}
          </div>
        ))}
        {checkpoint && (
          <>
            <h3>{t("The signed summary")}</h3>
            <pre tabIndex={0}>{`${checkpoint.statement}\nsignature ${checkpoint.signature}`}</pre>
            {checkpoint.address && <p><a href={checkpoint.address}>{t("Every summary, with its timestamp")}</a></p>}
          </>
        )}
      </details>
    </section>
  );
}
