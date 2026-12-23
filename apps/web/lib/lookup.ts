import { headers } from "next/headers";

/** Apps ask for the same preview card many times, and it never states today's answer, so it can be reused. */
export const REUSED: RequestInit = { next: { revalidate: 300 } };

/** For a page: always today's answer, counted against the visitor rather than this server. */
async function forVisitor(): Promise<RequestInit> {
  const key = process.env.WEB_SERVER_KEY;
  // The last entry is the one our own proxy added; anything before it was written by the client.
  const ip = (await headers()).get("x-forwarded-for")?.split(",").pop()?.trim();
  return { cache: "no-store", headers: key && ip ? { "x-web-key": key, "x-visitor-ip": ip } : {} };
}

/** Public data from the API, fetched by this server. With neither `data` nor `missing`, the lookup itself failed. */
export async function lookUp(path: string, init?: RequestInit) {
  const options = init ?? (await forVisitor());
  const api = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
  try {
    const res = await fetch(`${api.replace(/\/+$/, "")}${path}`, { ...options, signal: AbortSignal.timeout(3000) });
    return { missing: res.status === 404, data: res.ok ? await res.json() : null };
  } catch {
    return { missing: false, data: null };
  }
}
