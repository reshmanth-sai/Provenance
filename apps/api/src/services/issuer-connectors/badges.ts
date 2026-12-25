import type { IssuerConnector } from "./types.js";

/** Sites where a badge has a public page. The graduate pastes its link; only the badge's ID is taken from it, never the address. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTHING = { parsedName: null, notFound: false };
const words = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 200) : null);

/** Undocumented, but it is what Credly's own badge page reads. If it changes, lookups say "couldn't tell". */
export const credlyConnector: IssuerConnector = {
  id: "credly",
  displayName: "Credly",
  aliases: [],
  host: "www.credly.com",
  pathTemplates: ["/api/v1/public_badges/{code}"],
  codePattern: UUID,
  codeIn: ({ hostname, pathname }) => (/^(www\.)?credly\.com$/.test(hostname) ? /^\/badges\/([^/]+)/.exec(pathname)?.[1] : undefined),
  parseResponse(body) {
    const badge = JSON.parse(body).data;
    if (badge?.state !== "accepted" || badge.public !== true) return NOTHING; // withdrawn, or hidden by its owner
    const by = words(badge.issuer?.summary)?.replace(/^issued by /i, "");
    return { parsedName: words(badge.issued_to), notFound: false, title: words(badge.badge_template?.name), by, expires: words(badge.expires_at_date) };
  },
};

/** Accredible publishes each credential as an Open Badges 2.0 file. It leaves out who issued it and what for. */
export const accredibleConnector: IssuerConnector = {
  id: "accredible",
  displayName: "Accredible",
  aliases: [],
  host: "api.accredible.com",
  pathTemplates: ["/v1/obi/badge_assertions/{code}"],
  codePattern: /^([0-9]{1,12}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
  codeIn: ({ hostname, pathname }) => (/^(www\.)?credential\.net$/.test(hostname) ? /^\/([^/]+)\/?$/.exec(pathname)?.[1] : undefined),
  parseResponse(body) {
    const badge = JSON.parse(body);
    if (badge?.type !== "Assertion" || badge.revoked) return NOTHING;
    return { parsedName: words(badge.recipient?.name), notFound: false, expires: words(badge.expires) };
  },
};

/** The badge a link leads to, or null if it isn't one of theirs. */
export function badgeIn(text: string | null | undefined): { connector: IssuerConnector; code: string } | null {
  const link = text?.trim().replace(/^(?=(www\.)?(credly\.com|credential\.net)\/)/i, "https://");
  if (!link || !URL.canParse(link)) return null;
  const url = new URL(link);
  for (const connector of [credlyConnector, accredibleConnector]) {
    const code = url.protocol === "https:" && connector.codeIn!(url);
    if (code && connector.codePattern.test(code)) return { connector, code: code.toLowerCase() };
  }
  return null;
}
