import type { Metadata } from "next";
import { english, inBoth } from "../../lib/words";
import View from "./View";

export const metadata: Metadata = {
  title: "Check a degree",
  description: "Paste the link you were sent, or drop in the PDF, and see what the institution’s own record says.",
  alternates: inBoth("/verify"),
};

export default function CheckPage() {
  return <View t={english} />;
}
