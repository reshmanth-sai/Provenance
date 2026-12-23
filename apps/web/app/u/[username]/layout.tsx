import type { Metadata } from "next";

// Candidate pages stay out of search engines unless the candidate opts in (planned for Phase 2).
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function NoIndexLayout({ children }: { children: React.ReactNode }) {
  return children;
}
