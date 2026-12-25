import type { Metadata } from "next";
import { english, inBoth } from "../../lib/words";
import View from "./View";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Provenance keeps about you, who can see it, how long it stays and what can’t be deleted.",
  alternates: inBoth("/privacy"),
};

export default function PrivacyPage() {
  return <View t={english} />;
}
