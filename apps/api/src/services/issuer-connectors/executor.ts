import crypto from "crypto";
import { prisma } from "@provenance/db";
import { About, IssuerConnector, ConnectorLookupResult, ConnectorLookupOutcome, CodeSource } from "./types.js";
import { SignalItem } from "../analysis-pipeline.js";
import { log } from "../../lib/log.js";
import { compareNames } from "../holder.js";

export interface RequestBudget {
  outboundRequestCount: number;
  maxOutboundRequests: number;
}

/**
 * Executes an anti-SSRF issuer lookup against a connector's public verification page.
 * Implements strict same-host redirect validation (max 2 hops), exact host constant assertion,
 * request budget tracking (max 8 requests across all candidates per upload), 5s timeout,
 * 512KB body cap, and safe logging.
 */
export async function executeIssuerLookup(params: {
  connector: IssuerConnector;
  code: string;
  candidateName: string;
  codeSource?: CodeSource;
  documentId?: string;
  budget?: RequestBudget;
}): Promise<ConnectorLookupResult> {
  const { connector, code, candidateName, codeSource = "candidate_entered", documentId, budget } = params;

  // Control 1: Global kill switch
  if (process.env.ISSUER_LOOKUP_ENABLED === "false") {
    log.info(`[ISSUER-LOOKUP] Skipped: ISSUER_LOOKUP_ENABLED is set to false`);
    return {
      outcome: "unavailable",
      httpStatus: null,
      rawNameHash: null,
      codeSource,
    };
  }

  // Control 2: Pre-request strict code validation
  if (!connector.codePattern.test(code)) {
    log.warn(`[ISSUER-LOOKUP] Rejected: the code failed pre-request pattern validation`);
    return {
      outcome: "unavailable",
      httpStatus: null,
      rawNameHash: null,
      codeSource,
    };
  }

  // Control 3: 24-hour cache check to prevent redundant outbound traffic. Only for "not found": whether a name
  // matches depends on who is asking, so an earlier person's answer must never be reused for someone else.
  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  try {
    const cached = await prisma.issuerLookup.findFirst({
      where: {
        connectorId: connector.id,
        code,
        outcome: "code_not_found",
        checkedAt: { gte: twentyFourHoursAgo },
      },
      orderBy: { checkedAt: "desc" },
    });

    if (cached) {
      log.info(`[ISSUER-LOOKUP] Cache hit for ${connector.id} (outcome: ${cached.outcome}, checkedAt: ${cached.checkedAt.toISOString()})`);
      if (documentId) {
        try {
          await prisma.issuerLookup.create({
            data: {
              documentId,
              connectorId: connector.id,
              code,
              codeSource,
              outcome: cached.outcome,
              httpStatus: cached.httpStatus,
              rawNameHash: cached.rawNameHash,
            },
          });
        } catch (saveErr) {
          log.warn("[ISSUER-LOOKUP] Error recording cached IssuerLookup record:", saveErr);
        }
      }
      return {
        outcome: cached.outcome as ConnectorLookupOutcome,
        httpStatus: cached.httpStatus,
        rawNameHash: cached.rawNameHash,
        codeSource,
        signal: buildSignal(cached.outcome as ConnectorLookupOutcome, connector, code, codeSource),
      };
    }
  } catch (dbErr) {
    log.warn("[ISSUER-LOOKUP] Cache lookup error:", dbErr);
  }

  // Budget Enforcement: Check if outbound request budget is exhausted
  if (budget && budget.outboundRequestCount >= budget.maxOutboundRequests) {
    log.warn(`[ISSUER-LOOKUP] Outbound request budget exhausted (${budget.outboundRequestCount}/${budget.maxOutboundRequests}). Skipping network request`);
    return {
      outcome: "unavailable",
      httpStatus: null,
      rawNameHash: null,
      codeSource,
      signal: buildSignal("unavailable", connector, code, codeSource),
    };
  }

  let finalOutcome: ConnectorLookupOutcome = "unavailable";
  let lastHttpStatus: number | null = null;
  let rawNameHash: string | null = null;
  let matchedTemplate: string | undefined = undefined;
  let about: About = {};

  // Control 4: Sequential requests capped at 3 path templates, short-circuiting on decisive outcome
  const templatesToTry = connector.pathTemplates.slice(0, 3);

  for (const template of templatesToTry) {
    // Check budget before attempting next template
    if (budget && budget.outboundRequestCount >= budget.maxOutboundRequests) {
      log.warn(`[ISSUER-LOOKUP] Outbound request budget limit reached (${budget.outboundRequestCount}/${budget.maxOutboundRequests})`);
      break;
    }

    const encodedCode = encodeURIComponent(code);
    const initialPath = template.replace("{code}", encodedCode);
    let currentUrl = new URL(`https://${connector.host}${initialPath}`);
    let redirectHops = 0;
    const maxHops = 2;

    while (redirectHops <= maxHops) {
      // Control 5: Host and HTTPS scheme assertion on EVERY hop
      if (currentUrl.host !== connector.host || currentUrl.protocol !== "https:") {
        log.warn(`[ISSUER-LOOKUP] SSRF safety violation: destination '${currentUrl.host}' does not match connector host '${connector.host}' or protocol '${currentUrl.protocol}'`);
        finalOutcome = "unavailable";
        break;
      }

      // Check budget before dispatching HTTP request
      if (budget && budget.outboundRequestCount >= budget.maxOutboundRequests) {
        log.warn(`[ISSUER-LOOKUP] Outbound request budget limit reached before hop ${redirectHops + 1}`);
        finalOutcome = "unavailable";
        break;
      }

      // Control 6: 5 seconds for the whole answer, not only its start
      const signal = AbortSignal.timeout(5000);
      const startTime = Date.now();

      let response: Response;
      try {
        if (budget) {
          budget.outboundRequestCount++;
        }

        // Control 7: manual redirect policy (re-asserting host check on each hop)
        response = await fetch(currentUrl.toString(), {
          method: "GET",
          headers: {
            "User-Agent": "Provenance-Credential-Verifier/1.0 (+https://provenance.org)",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          },
          redirect: "manual",
          signal,
        });
      } catch (reqErr: any) {
        const durationMs = Date.now() - startTime;
        log.warn(`[ISSUER-LOOKUP] Request error for ${template}: ${reqErr?.message || reqErr} (${durationMs}ms)`);
        break;
      }

      const durationMs = Date.now() - startTime;
      lastHttpStatus = response.status;

      // Control 8: Safe request logging (never log response bodies or private identifiers)
      log.info(`[ISSUER-LOOKUP] ${new Date().toISOString()} | Host: ${connector.host} | Path: ${template} | Code source: ${codeSource} | Status: ${response.status} | Duration: ${durationMs}ms | Hop: ${redirectHops + 1} | Budget: ${budget ? `${budget.outboundRequestCount}/${budget.maxOutboundRequests}` : 'N/A'}`);

      // Handle Redirect (3xx) — Follow ONLY if same-host and under hop limit
      if (response.status >= 300 && response.status < 400) {
        const locationHeader = response.headers.get("location");
        if (!locationHeader) {
          log.warn(`[ISSUER-LOOKUP] Redirect ${response.status} missing Location header`);
          break;
        }

        let nextUrl: URL;
        try {
          nextUrl = new URL(locationHeader, currentUrl);
        } catch {
          log.warn(`[ISSUER-LOOKUP] Redirect ${response.status} has an unparseable Location header`);
          break;
        }

        // Re-assert exact host equality and https
        if (nextUrl.host !== connector.host || nextUrl.protocol !== "https:") {
          log.warn(`[ISSUER-LOOKUP] Aborting redirect to foreign destination: ${nextUrl.host}`);
          finalOutcome = "unavailable";
          break;
        }

        currentUrl = nextUrl;
        redirectHops++;
        if (redirectHops > maxHops) {
          log.warn(`[ISSUER-LOOKUP] Exceeded maximum redirect hop limit (${maxHops})`);
          break;
        }
        continue;
      }

      if (response.status === 404) {
        finalOutcome = "code_not_found";
        matchedTemplate = template;
        break;
      }

      if (response.status === 200) {
        // Control 9: no more than 512KB is downloaded
        let parseRes: ReturnType<IssuerConnector["parseResponse"]>;
        try {
          parseRes = connector.parseResponse(await readStart(response), code);
        } catch (error) {
          log.warn(`[ISSUER-LOOKUP] Unreadable answer for ${template}: ${(error as Error).name}`); // its message can quote the page
          break;
        }

        if (parseRes.notFound) {
          finalOutcome = "code_not_found";
          matchedTemplate = template;
          break;
        } else if (parseRes.parsedName) {
          // Control 10: SHA-256 hash storage of parsed name (never store plaintext name)
          rawNameHash = crypto.createHash("sha256").update(parseRes.parsedName.toLowerCase().trim()).digest("hex");
          const nameMatches = compareNames(parseRes.parsedName, candidateName);

          finalOutcome = nameMatches ? "name_match" : "name_mismatch";
          matchedTemplate = template;
          about = parseRes;
          break;
        } else {
          // Failure to parse a name MUST degrade to unavailable, NEVER to name_mismatch
          finalOutcome = "unavailable";
        }
      }
      break;
    }

    if (finalOutcome === "name_match" || finalOutcome === "name_mismatch" || finalOutcome === "code_not_found") {
      break;
    }
  }

  // Safety Core: If code was reconstructed, a not-found or absent result proves nothing -> degrade to unavailable
  if (codeSource === "ocr_reconstructed" && finalOutcome === "code_not_found") {
    finalOutcome = "unavailable";
  }

  // Persist IssuerLookup record individually in 24-hour cache
  if (documentId) {
    try {
      await prisma.issuerLookup.create({
        data: {
          documentId,
          connectorId: connector.id,
          code,
          codeSource,
          outcome: finalOutcome,
          httpStatus: lastHttpStatus,
          rawNameHash,
        },
      });
    } catch (saveErr) {
      log.warn("[ISSUER-LOOKUP] Error saving IssuerLookup record:", saveErr);
    }
  }

  return {
    outcome: finalOutcome,
    httpStatus: lastHttpStatus,
    rawNameHash,
    codeSource,
    matchedTemplate,
    signal: buildSignal(finalOutcome, connector, code, codeSource, about),
  };
}

const LARGEST = 512 * 1024;
async function readStart(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= LARGEST) break; // leaving the loop closes the connection
  }
  return Buffer.concat(chunks).subarray(0, LARGEST).toString("utf8");
}

/** Badge sites often don't check who anyone is, so even a match is only a pointer for the reviewer. */
function badgeSignal(outcome: ConnectorLookupOutcome, { displayName }: IssuerConnector, { title, by, expires }: About): SignalItem {
  if (outcome === "code_not_found") {
    return {
      signalType: "badge_not_found",
      signalValue: { fact: `${displayName} has no public badge at the link that was given.`, disclaimer: "The holder may have hidden it, or the link may have a mistake in it. A withdrawn badge can disappear too." },
      severity: "review_recommended",
    };
  }
  const what = title ? `The badge is “${title}”${by ? `, issued by ${by}` : ""}.` : `${displayName} doesn’t say here what it is for, so open the link to see.`;
  const until = expires ? ` It has an end date: ${expires.slice(0, 10)}.` : "";
  const same = outcome === "name_match";
  return {
    signalType: same ? "badge_name_match" : "badge_name_mismatch",
    signalValue: {
      fact: `The badge at the ${displayName} link carries ${same ? "the same name as this person’s profile" : "a different name from this person’s profile"}. ${what}${until}`,
      disclaimer: same ? "Compare it with the document: a badge for something else can carry the same name. This doesn’t confirm the degree." : "Name changes, spelling in another alphabet and a different name order can cause this in genuine cases.",
    },
    severity: same ? "low_concern" : "review_recommended",
  };
}

/**
 * Builds the labeled SignalItem based on lookup outcome and code source provenance.
 */
export function buildSignal(
  outcome: ConnectorLookupOutcome,
  connector: IssuerConnector,
  code: string,
  codeSource: CodeSource = "candidate_entered",
  about: About = {}
): SignalItem | undefined {
  if (connector.codeIn && outcome !== "unavailable") return badgeSignal(outcome, connector, about);
  switch (outcome) {
    case "name_match":
      return {
        signalType: "issuer_lookup_name_match",
        signalValue: {
          fact: `Public verification page published by ${connector.displayName} for ${codeSource === "ocr_reconstructed" ? "reconstructed " : ""}code ${code} confirms matching candidate name`,
          disclaimer:
            codeSource === "ocr_reconstructed"
              ? "The credential code was reconstructed from imperfect text extraction and may resolve to a different person's credential. This does not alter verification status."
              : "This confirms only that a public verification page published by the issuer lists this name for this code. It is not the same as the issuing institution confirming this credential through Provenance, and does not alter the credential's verification status.",
          codeSource,
        },
        severity: "low_concern",
      };

    case "name_mismatch":
      return {
        signalType: "issuer_lookup_name_mismatch",
        signalValue: {
          fact:
            codeSource === "ocr_reconstructed"
              ? `The public verification page published by ${connector.displayName} for reconstructed code ${code} lists a different name than the one on the submitted document`
              : `The public verification page published by ${connector.displayName} for code ${code} lists a different name than the one on the submitted document`,
          disclaimer:
            codeSource === "ocr_reconstructed"
              ? "The credential code was reconstructed from imperfect text extraction and may resolve to a different person's credential. Legal name changes, transliteration, and differing name order can also cause mismatches."
              : "Legal name changes, transliteration, and differing name order can cause legitimate mismatches on public verification registries.",
          codeSource,
        },
        severity: "review_recommended",
      };

    case "code_not_found":
      // Reconstructed codes are never allowed to raise code_not_found
      if (codeSource === "ocr_reconstructed") {
        return {
          signalType: "issuer_lookup_unavailable",
          signalValue: {
            fact: `Public verification lookup for ${connector.displayName} could not be completed at this time`,
            disclaimer:
              "Network timeouts, third-party page layout updates, or rate limits can prevent public verification lookups from completing.",
            codeSource,
          },
          severity: "inconclusive",
        };
      }

      return {
        signalType: "issuer_lookup_code_not_found",
        signalValue: {
          fact: `Credential code ${code} was not found on the public verification registry for ${connector.displayName}`,
          disclaimer:
            "Expired, withdrawn, or regionally restricted credential pages can return not-found for legitimately issued credentials.",
          codeSource,
        },
        severity: "review_recommended",
      };

    case "unavailable":
      return {
        signalType: "issuer_lookup_unavailable",
        signalValue: {
          fact: `Public verification lookup for ${connector.displayName} could not be completed at this time`,
          disclaimer:
            "Network timeouts, third-party page layout updates, or rate limits can prevent public verification lookups from completing.",
          codeSource,
        },
        severity: "inconclusive",
      };

    default:
      return undefined;
  }
}
