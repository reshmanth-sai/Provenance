import { SignalItem } from "../analysis-pipeline.js";

export interface IssuerConnector {
  id: string;
  displayName: string;
  aliases: string[];
  host: string;
  pathTemplates: string[];
  codePattern: RegExp;
  /** Finds the code in a link the graduate typed. Only for sites that are chosen by link instead of by name. */
  codeIn?(link: URL): string | undefined;
  parseResponse(html: string, code: string): { parsedName: string | null; notFound: boolean } & About;
}

/** What a badge is for, so a reviewer can tell whether it is the one on the document. */
export interface About { title?: string | null; by?: string | null; expires?: string | null }

export type ConnectorLookupOutcome =
  | "name_match"
  | "name_mismatch"
  | "code_not_found"
  | "unavailable";

export type CodeSource = "candidate_entered" | "ocr_exact" | "ocr_reconstructed";

export interface ConnectorLookupResult {
  outcome: ConnectorLookupOutcome;
  httpStatus: number | null;
  rawNameHash: string | null;
  codeSource?: CodeSource;
  matchedTemplate?: string;
  signal?: SignalItem;
}
