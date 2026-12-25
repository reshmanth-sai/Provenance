import type { Metadata } from "next";
import { english, inBoth } from "../lib/words";
import HomeView from "./HomeView";

export const metadata: Metadata = {
  alternates: inBoth("/"),
};

export default function HomePage() {
  return <HomeView t={english} />;
}
