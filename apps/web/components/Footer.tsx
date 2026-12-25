"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import SHELL from "../lib/hi/shell";
import { english, hindi, isHindi } from "../lib/words";

const LINKS = [
  ["/verify", "Check a degree"],
  ["/how-it-works", "How it works"],
  ["/institutions", "Institutions"],
  ["/register", "For graduates"],
  ["/register/institution", "For institutions"],
  ["/employers", "For employers"],
  ["/privacy", "Privacy"],
  ["/login", "Sign in"],
] as const;

export default function Footer() {
  const hi = isHindi(usePathname());
  const t = hi ? hindi(SHELL) : english;
  return (
    <footer lang={hi ? "hi" : undefined} className="mt-auto border-t border-rule bg-paper text-[15px] text-soft">
      <div className="mx-auto box-content flex max-w-[1280px] flex-col gap-x-10 gap-y-4 px-[max(5vw,20px)] py-9 md:flex-row md:flex-wrap md:items-center">
        <span className="font-caslon text-2xl leading-none text-ink">Provenance</span>
        <nav aria-label={t("Footer")} className="flex flex-wrap gap-x-7">
          {LINKS.map(([href, label]) => (
            <Link key={href} href={t.to(href)} className="inline-flex min-h-11 items-center hover:text-ink transition-colors">{t(label)}</Link>
          ))}
        </nav>
        <p className="md:basis-full">{t("Open source, MIT licence. The people on the home page are made up.")}</p>
      </div>
    </footer>
  );
}
