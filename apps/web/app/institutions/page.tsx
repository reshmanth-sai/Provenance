import type { Metadata } from "next";
import Link from "next/link";
import home from "../../components/home/home.module.css";
import kit from "../../components/register/register.module.css";
import { lookUp } from "../../lib/lookup";
import Problem from "../verify/[id]/Problem";
import styles from "./institutions.module.css";

export const metadata: Metadata = {
  title: "Institutions",
  description: "Every institution that can confirm degrees on Provenance, with its proved web address and public key.",
};

interface Row { id: string; name: string; domain: string | null; approvedAt: string | null }

export default async function InstitutionsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; page?: string | string[] }> }) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const page = Math.min(Math.max(Math.trunc(Number(params.page)) || 1, 1), 1000);
  const address = (n: number) => `/institutions?${new URLSearchParams({ ...(q && { q }), ...(n > 1 && { page: String(n) }) })}`;
  const { data } = await lookUp(address(page));
  if (!data) return <Problem title="We couldn’t load the list just now." text="Wait a minute and try again." href={address(page)} link="Try again" />;
  const { institutions, more } = data as { institutions: Row[]; more: boolean };

  return (
    <div className={`${home.page} ${styles.list}`}>
      <h1>Who can confirm a degree here.</h1>
      <p className={styles.lede}>An administrator reviews each institution before it can confirm anything. A web address appears only once the institution has proved it controls it.</p>
      <form action="/institutions" role="search" className={`${kit.field} ${styles.search}`}>
        <label htmlFor="q">Name or web address</label>
        <div>
          <input id="q" name="q" type="search" key={q} defaultValue={q} maxLength={100} autoCapitalize="none" spellCheck={false} />
          <button className={home.button}>Search</button>
        </div>
      </form>

      {institutions.length > 0 ? (
        <ul className={kit.rows}>
          {institutions.map((i) => (
            <li key={i.id}>
              {/* Each page checks a whole record, so loading them all ahead would use up the visitor's limit. */}
              <Link href={`/institutions/${i.id}`} prefetch={false} className={styles.row}>
                <span className={styles.name}>{i.name}</span>
                <span>{i.domain ?? "Web address not proved"}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className={kit.empty}>
          <h2>{q ? `Nothing here matches “${q}”.` : "No institutions here yet."}</h2>
          {q && <p>If a degree claims to be confirmed by an institution that isn’t listed, ask the institution directly.</p>}
        </div>
      )}
      {(page > 1 || more) && (
        <nav aria-label="Pages" className={home.doors}>
          {page > 1 && <Link href={address(page - 1)}>Previous</Link>}
          {more && <Link href={address(page + 1)}>Next</Link>}
        </nav>
      )}
    </div>
  );
}
