import type { Metadata } from "next";

// Candidate pages stay out of search engines unless the candidate opts in (planned for Phase 2).
const title = "Check this degree";
const description = "Open the link to see what the institution’s own record says today.";

// No lookup here: these words appear on every visit, and the shared picture carries the details.
export const metadata: Metadata = {
  title,
  description,
  openGraph: { type: "website", siteName: "Provenance", title, description },
  twitter: { card: "summary_large_image", title, description },
  robots: { index: false, follow: false },
};

export default function NoIndexLayout({ children }: { children: React.ReactNode }) {
  return children;
}
