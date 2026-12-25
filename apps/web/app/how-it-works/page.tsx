import type { Metadata } from "next";
import { english, inBoth } from "../../lib/words";
import View from "./View";

export const metadata: Metadata = {
  title: "How it works",
  description: "What happens to a degree between the registrar’s desk and your screen, what is public, and how to check it without us.",
  alternates: inBoth("/how-it-works"),
};

export default function HowItWorksPage() {
  return <View t={english} />;
}
