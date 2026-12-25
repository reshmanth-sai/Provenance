"use client";

import { createContext, useContext } from "react";
import PARTS from "../lib/hi/parts";
import { english, hindi, type T } from "../lib/words";

export type Words = T<keyof typeof PARTS>;
const Language = createContext<Words>(english);
const words = hindi(PARTS);

/** The language of the page around this component. */
export const useT = () => useContext(Language);

export function Hindi({ children }: { children: React.ReactNode }) {
  return <Language.Provider value={words}><div lang="hi">{children}</div></Language.Provider>;
}
