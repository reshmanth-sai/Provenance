import type { Outcome, Outcomes, Proof } from "../../../lib/proof";
import kit from "../../../components/register/register.module.css";
import check from "../verify.module.css";

const DAY = { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" } as const;
const BROWSER: Record<Outcome | "waiting", [string, string]> = {
  ok: ["good", "Checked by your browser"],
  bad: ["bad", "Doesn’t match"],
  unknown: ["plain", "Your browser couldn’t check"],
  waiting: ["plain", "Checking…"],
};

/** Says who did each check, because a visitor has to take our word for ours but not for their own browser's. */
export default function Checks({ who, domain, named, entries, proof, outcomes }: {
  who: string; domain: string | null; named: boolean; entries: number; proof: Proof; outcomes: Outcomes | null;
}) {
  const { checkpoint } = proof;
  const browser = (step: keyof Outcomes) => BROWSER[outcomes?.[step] ?? "waiting"];
  const ours: [string, string] = ["plain", "Checked by Provenance"];
  const covered = checkpoint?.entries ?? 0;

  const steps: Array<[string, string, [string, string]]> = [
    ["The institution is real", domain ? `${who} proved it controls ${domain}, and we approved it.` : `We approved ${who} to confirm degrees here.`, ours],
    ["These details are the ones on file", `Change one letter of the ${named ? "name, title" : "title"} or year, and the fingerprint and its seal come out different.`, browser("details")],
    ...(checkpoint ? [
      ["The entry is in a public summary", `${covered === 1 ? "It is the only entry" : `It is one of ${covered.toLocaleString("en")} entries`} in the summary made on ${new Date(checkpoint.madeAt).toLocaleDateString("en-GB", DAY)}. The proof shows nothing about anyone else’s.`, browser("included")],
      ["The summary is signed for the institution", "The signature fits its public key. We hold the private half for them.", browser("signed")],
      ...(checkpoint.stampedBy ? [["The date was confirmed from outside", "A separate service signed the summary with the time, so nobody can backdate a rewritten one.", ["plain", `Signed by ${checkpoint.stampedBy}`]]] : []),
    ] as Array<[string, string, [string, string]]> : [
      ["Not in a public summary yet", "New entries go into the next one.", ["plain", "Waiting"]] as [string, string, [string, string]],
    ]),
    ["Nothing on the record was changed", `We went through ${entries === 1 ? "the one entry" : `all ${entries.toLocaleString("en")} entries`} and compared them with every summary so far.`, ours],
  ];

  return (
    <section className={check.how}>
      <h2>How we checked</h2>
      <ol>
        {steps.map(([title, text, [tone, label]]) => (
          <li key={title}>
            <div><b>{title}</b><p>{text}</p></div>
            <span className={kit.status} data-tone={tone}>{label}</span>
          </li>
        ))}
      </ol>
      <details>
        <summary>See the proof</summary>
        {proof.entries.map(({ text, path }, i) => text && (
          <div key={i}>
            <h3>{i === 0 ? "The entry" : "The later entry"}</h3>
            <p>Its fingerprint is the SHA-256 of this text. The last line seals the private details.</p>
            <pre tabIndex={0}>{text}</pre>
            {path && path.length > 0 && <><h3>From its fingerprint to the root</h3><pre tabIndex={0}>{path.join("\n")}</pre></>}
          </div>
        ))}
        {checkpoint && (
          <>
            <h3>The signed summary</h3>
            <pre tabIndex={0}>{`${checkpoint.statement}\nsignature ${checkpoint.signature}`}</pre>
            {checkpoint.address && <p><a href={checkpoint.address}>Every summary, with its timestamp</a></p>}
          </>
        )}
      </details>
    </section>
  );
}
