import { Status, s, type Tone } from "./index";

export interface Check {
  id: string;
  signalType: string;
  signalValue: { fact?: string; disclaimer?: string };
  severity: string;
}

const RESULT: Record<string, [Tone, string]> = {
  review_recommended: ["bad", "Look closer"],
  inconclusive: ["wait", "Couldn’t tell"],
  low_concern: ["plain", "Nothing odd"],
};

/** What the automatic checks noticed about a file. They are hints for a person, never a verdict. */
export default function Checks({ checks }: { checks: Check[] }) {
  if (checks.length === 0) return <p className={s.soft}>The checks ran and had nothing to point out.</p>;
  return (
    <ul className={s.rows}>
      {checks.map((c) => {
        const [tone, label] = RESULT[c.severity] ?? ["plain", c.severity.replace(/_/g, " ")];
        const name = c.signalType.replace(/_/g, " ").replace(/^pdf/, "PDF");
        return (
          <li key={c.id}>
            <div className={s.what}>
              <strong>{name[0].toUpperCase() + name.slice(1)}</strong>
              <p className={s.why}>{c.signalValue.fact ?? "No details were recorded."}</p>
              {c.signalValue.disclaimer && <p>{c.signalValue.disclaimer}</p>}
            </div>
            <Status tone={tone}>{label}</Status>
          </li>
        );
      })}
    </ul>
  );
}
