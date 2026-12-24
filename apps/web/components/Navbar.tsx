"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import { homeFor, isAppPage } from "../lib/home";
import ThemeToggle from "./ThemeToggle";

const LINK = "inline-flex min-h-11 items-center px-3 text-soft hover:text-ink transition-colors";

export default function Navbar() {
  const { user } = useAuth();
  const inApp = isAppPage(usePathname());

  return (
    <header className="sticky top-0 z-50 bg-paper border-b border-rule">
      <div className="mx-auto box-content flex h-16 max-w-[1280px] items-center justify-between gap-4 px-[max(5vw,20px)]">
        <Link href="/" className="font-caslon text-[27px] leading-none tracking-tight text-ink">Provenance</Link>

        <nav aria-label="Site" className="flex items-center gap-2 sm:gap-3 text-[15px] font-medium">
          <ThemeToggle />
          {!inApp && <Link href="/how-it-works" className="hidden md:inline-flex min-h-11 items-center px-3 text-soft hover:text-ink transition-colors">How it works</Link>}
          {!inApp && <Link href="/verify" className="hidden sm:inline-flex min-h-11 items-center px-3 text-soft hover:text-ink transition-colors">Check a degree</Link>}
          {user && !inApp && <Link href={homeFor(user)} className={`${LINK} whitespace-nowrap`}>{homeFor(user) === "/dashboard" ? "Your degrees" : "Your work"}</Link>}
          {!user && !inApp && (
            <>
              <Link href="/login" className={LINK}>Sign in</Link>
              <Link href="/register" className="hidden min-[370px]:inline-flex min-h-11 items-center rounded-[3px] bg-ink px-4 text-paper transition-transform duration-150 active:scale-[0.97]">Register</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
