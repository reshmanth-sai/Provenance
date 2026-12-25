import type { Metadata } from "next";
import View from "../../how-it-works/View";
import PAGES from "../../../lib/hi/pages";
import { hindi, inBoth } from "../../../lib/words";

export const metadata: Metadata = {
  title: "यह कैसे काम करता है",
  description: "रजिस्ट्रार के दफ़्तर से आपकी स्क्रीन तक डिग्री के साथ क्या-क्या होता है, क्या सार्वजनिक है, और हमारे बिना उसे कैसे जाँचें।",
  alternates: inBoth("/how-it-works"),
};

export default function HindiPage() {
  return <View t={hindi(PAGES)} />;
}
