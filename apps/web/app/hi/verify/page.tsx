import type { Metadata } from "next";
import View from "../../verify/View";
import PAGES from "../../../lib/hi/pages";
import { hindi, inBoth } from "../../../lib/words";

export const metadata: Metadata = {
  title: "डिग्री जाँचें",
  description: "जो लिंक आपको मिला है उसे पेस्ट करें, या PDF यहाँ डालें, और देखें कि संस्थान का अपना रिकॉर्ड क्या कहता है।",
  alternates: inBoth("/verify"),
};

export default function HindiPage() {
  return <View t={hindi(PAGES)} />;
}
