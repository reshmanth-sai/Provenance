import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { env } from "../env.js";

/** Requests to an address a stranger typed in. Without these limits our server could be sent to look around its own network. */

const closed = new net.BlockList();
for (const [range, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) closed.addSubnet(range, bits, "ipv4");
// Inside the public range, but these can wrap a private IPv4 address or are kept for examples.
for (const [range, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) closed.addSubnet(range, bits, "ipv6");
const open6 = new net.BlockList();
open6.addSubnet("2000::", 3, "ipv6");

export function isPublic(ip: string): boolean {
  if (net.isIPv4(ip)) return !closed.check(ip, "ipv4");
  return net.isIPv6(ip) && open6.check(ip, "ipv6") && !closed.check(ip, "ipv6");
}

const PRIVATE = "The address leads to a private network";

/** Runs as part of connecting, so the address that was checked is the one that is used. */
const publicLookup: net.LookupFunction = (host, options, done) => {
  dns.lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error, "", 4);
    if (!found.length || !found.every(({ address }) => isPublic(address))) return done(Object.assign(new Error(PRIVATE), { code: "EPRIVATE" }), "", 4);
    if (options.all) return done(null, found);
    done(null, found[0].address, found[0].family);
  });
};

const isLocalTest = (url: URL) => env.NODE_ENV !== "production" && url.protocol === "http:" && url.hostname === "localhost";

/** What is wrong with an address, or null. */
export function addressProblem(text: string): string | null {
  if (!URL.canParse(text)) return "Enter a full address that starts with https://";
  const url = new URL(text);
  if (isLocalTest(url)) return null;
  if (url.protocol !== "https:") return "The address must start with https://";
  if (url.username || url.password) return "Leave the user name and password out of the address";
  if (url.port) return "Leave the port number out of the address";
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) ? !isPublic(host) : !host.includes(".") || /\.(local|internal|localhost)\.?$/.test(host)) return PRIVATE;
  return null;
}

/** Sends JSON once: no redirects, 10 seconds at most, and the reply's words are never read. Returns what went wrong, or null. */
export function post(address: string, body: string, headers: Record<string, string>): Promise<string | null> {
  const problem = addressProblem(address);
  if (problem) return Promise.resolve(problem);
  const url = new URL(address);
  const local = isLocalTest(url);
  return new Promise((resolve) => {
    const req = (local ? http : https).request(url, {
      method: "POST",
      agent: false,
      signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "User-Agent": "Provenance", ...headers },
      ...(!local && { lookup: publicLookup }),
    }, (res) => {
      const status = res.statusCode ?? 0;
      resolve(status >= 200 && status < 300 ? null : `Your server answered ${status}`);
      res.destroy();
    });
    req.on("error", (error: NodeJS.ErrnoException) => resolve(
      error.name === "TimeoutError" || error.name === "AbortError" ? "Your server didn’t answer within 10 seconds"
        : error.code === "EPRIVATE" ? PRIVATE
        : error.code === "ENOTFOUND" ? "There is no server at that address"
        : `The connection failed (${error.code ?? "unknown"})`));
    req.end(body);
  });
}
