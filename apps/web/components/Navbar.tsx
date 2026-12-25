"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import { homeFor, isAppPage } from "../lib/home";
import SHELL from "../lib/hi/shell";
import { english, hasHindi, hindi, inEnglish, inHindi, isHindi } from "../lib/words";
import ThemeToggle from "./ThemeToggle";

const LINK = "inline-flex min-h-11 items-center px-2 min-[360px]:px-3 text-soft hover:text-ink transition-colors";

export default function Navbar() {
  const { user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const inApp = isAppPage(pathname);
  const hi = isHindi(pathname);
  const t = hi ? hindi(SHELL) : english;
  // Keeps what follows the #, because a link that shows some facts carries them there.
  const other = hi ? inEnglish(pathname) : inHindi(pathname);

  return (
    <header lang={hi ? "hi" : undefined} className="sticky top-0 z-50 bg-paper border-b border-rule">
      <div className="mx-auto box-content flex h-16 max-w-[1280px] items-center justify-between gap-2 sm:gap-4 px-[max(5vw,20px)]">
        <Link href={t.to("/")} lang="en" className="font-caslon text-[27px] leading-none tracking-tight text-ink">Provenance</Link>

        <nav aria-label={t("Site")} className="flex items-center sm:gap-3 text-[15px] font-medium">
          {/* The phone's own font: ours would cost every English visitor a download for one letter. */}
          {(hi || hasHindi(pathname)) && (
            <Link href={other} onClick={(e: React.MouseEvent) => { if (window.location.hash) { e.preventDefault(); router.push(other + window.location.hash); } }} prefetch={false} lang={hi ? "en" : "hi"} hrefLang={hi ? "en" : "hi"} className={`${LINK} font-[system-ui]`}>
              {hi ? "English" : "हिन्दी"}
            </Link>
          )}
          <ThemeToggle />
          {!inApp && <Link href={t.to("/how-it-works")} className="hidden md:inline-flex min-h-11 items-center px-3 text-soft hover:text-ink transition-colors">{t("How it works")}</Link>}
          {!inApp && <Link href={t.to("/verify")} className="hidden sm:inline-flex min-h-11 items-center px-3 text-soft hover:text-ink transition-colors">{t("Check a degree")}</Link>}
          {user && !inApp && <Link href={homeFor(user)} className={`${LINK} whitespace-nowrap`}>{homeFor(user) === "/dashboard" ? t("Your degrees") : t("Your work")}</Link>}
          {!user && !inApp && (
            <>
              <Link href="/login" className={`${LINK} whitespace-nowrap`}>{t("Sign in")}</Link>
              <Link href="/register" className="hidden min-[480px]:inline-flex min-h-11 whitespace-nowrap items-center rounded-[3px] bg-ink px-4 text-paper transition-transform duration-150 active:scale-[0.97]">{t("Register")}</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
