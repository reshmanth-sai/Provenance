import type { Metadata } from "next";
import View from "./View";

const title = "Check a degree";
const description = "The holder chose which facts to show. Open the link to see them, and whether the institution stands behind them.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { type: "website", siteName: "Provenance", title, description },
  robots: { index: false, follow: false },
};

export default function FactsPage() {
  return <View />;
}
