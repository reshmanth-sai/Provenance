import type { Metadata } from "next";
import View from "../HomeView";
import PAGES from "../../lib/hi/pages";
import { hindi, inBoth } from "../../lib/words";

export const metadata: Metadata = {
  alternates: inBoth("/"),
};

export default function HindiPage() {
  return <View t={hindi(PAGES)} />;
}
