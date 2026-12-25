import type { Metadata } from "next";
import View from "../../privacy/View";
import PAGES from "../../../lib/hi/pages";
import { hindi, inBoth } from "../../../lib/words";

export const metadata: Metadata = {
  title: "निजता",
  description: "Provenance आपके बारे में क्या रखता है, उसे कौन देख सकता है, वह कितने समय तक रहता है और क्या मिटाया नहीं जा सकता।",
  alternates: inBoth("/privacy"),
};

export default function HindiPage() {
  return <View t={hindi(PAGES)} />;
}
