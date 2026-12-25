type Values = Record<string, string | number>;

/** Gives the words for one language. The English sentence is the key, so the pages stay readable as they are. */
export interface T<K extends string> {
  (text: K, values?: Values): string;
  date: (iso: string) => string;
  count: (n: number) => string;
  /** The same page in this language, or the English one where there is no other. */
  to: (path: string) => string;
}

const TRANSLATED = /^\/(verify(\/.*)?|how-it-works|privacy)?$/;
export const hasHindi = (path: string) => TRANSLATED.test(path);
export const isHindi = (path: string) => /^\/hi(\/|$)/.test(path);
export const inHindi = (path: string) => (path === "/" ? "/hi" : `/hi${path}`);
export const inEnglish = (path: string) => path.replace(/^\/hi(?=\/|$)/, "") || "/";

const fill = (text: string, values: Values = {}) => text.replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole));

// Browsers and the server spell Hindi months differently, and a page must read the same in both.
const MONTHS = ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"];
const hindiDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

export const english: T<string> = Object.assign((text: string, values?: Values) => fill(text, values), {
  date: (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
  count: (n: number) => n.toLocaleString("en"),
  to: (path: string) => path,
});

export const hindi = <K extends string>(words: Record<K, string>): T<K> =>
  Object.assign((text: K, values?: Values) => fill(words[text] ?? text, values), {
    date: hindiDate,
    count: (n: number) => n.toLocaleString("en-IN"),
    to: (path: string) => (hasHindi(path) ? inHindi(path) : path),
  });

/** Tells search engines that a page has a twin. `path` is the English address. */
export const inBoth = (path: string) => ({ languages: { en: path, hi: inHindi(path) } });
