import { Resolver } from "node:dns/promises";
import { env } from "../env.js";

/** The DNS TXT record an institution publishes to prove it controls its domain. */
export const domainRecord = (issuer: { domain: string; domainToken: string }) => ({
  name: `_provenance.${issuer.domain}`,
  value: `provenance-verify=${issuer.domainToken}`,
});

/** True if the record is published. Throws if DNS gives no usable answer, which proves nothing either way. */
export async function hasDomainRecord(issuer: { domain: string; domainToken: string }): Promise<boolean> {
  const { name, value } = domainRecord(issuer);
  const resolver = new Resolver({ timeout: 3000, tries: 2 });
  if (env.DNS_SERVER) resolver.setServers([env.DNS_SERVER]);
  try {
    const records = await resolver.resolveTxt(name);
    // One record can arrive in several chunks.
    return records.some((chunks) => chunks.join("").trim() === value);
  } catch (error) {
    if (["ENOTFOUND", "ENODATA"].includes((error as NodeJS.ErrnoException).code ?? "")) return false;
    throw error;
  }
}
