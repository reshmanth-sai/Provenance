"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import ThemeToggle from "./ThemeToggle";
import { Menu, X } from "lucide-react";

const ROLE_LINKS: Record<string, Array<{ href: string; label: string }>> = {
  candidate: [
    { href: "/dashboard", label: "Your degrees" },
    { href: "/dashboard/upload", label: "Add a degree" },
    { href: "/dashboard/profile", label: "Public page" },
  ],
  issuer_staff: [
    { href: "/issuer/queue", label: "Requests" },
    { href: "/issuer/issue", label: "Issue" },
    { href: "/issuer/credentials", label: "Degrees" },
    { href: "/issuer/chain", label: "Record" },
    { href: "/issuer/team", label: "Team" },
    { href: "/security", label: "Security" },
  ],
  platform_admin: [
    { href: "/admin", label: "Overview" },
    { href: "/admin/institutions", label: "Institutions" },
    { href: "/admin/users", label: "People" },
    { href: "/admin/audit-log", label: "Log" },
    { href: "/security", label: "Security" },
  ],
};

const ROLE_NAMES: Record<string, string> = {
  candidate: "Graduate", issuer_staff: "Institution staff", platform_admin: "Administrator",
};

const LINK = "flex min-h-11 items-center text-soft hover:text-ink transition-colors underline-offset-8 decoration-1";

export default function Navbar() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const links = user && !user.needsPasskey ? ROLE_LINKS[user.role] ?? [] : [];

  // A request being reviewed still belongs to Requests; /dashboard and /admin have their own sub-pages in the menu.
  const here = (href: string) => pathname === href || (href === "/issuer/queue" && pathname.startsWith(`${href}/`));

  // Close the phone menu whenever the route changes.
  useEffect(() => setMenuOpen(false), [pathname]);

  const handleLogout = () => {
    setMenuOpen(false);
    logout().then(() => router.push("/"));
  };

  return (
    <header className="sticky top-0 z-50 bg-paper border-b border-rule">
      <div className="mx-auto box-content flex h-16 max-w-[1280px] items-center justify-between gap-4 px-[max(5vw,20px)]">
        <div className="flex items-center gap-4 sm:gap-6">
          <Link href="/" className="font-caslon text-[27px] leading-none tracking-tight text-ink">Provenance</Link>
          {user && <span className="hidden sm:inline text-sm text-soft">{ROLE_NAMES[user.role]}</span>}
        </div>

        <nav aria-label="Main" className="flex items-center gap-2 sm:gap-3 text-[15px] font-medium">
          <ThemeToggle />

          {user ? (
            <>
              <div className="hidden lg:flex items-center gap-1">
                {links.map(({ href, label }) => (
                  <Link key={href} href={href} aria-current={here(href) ? "page" : undefined} className={`${LINK} px-3 aria-[current=page]:text-ink aria-[current=page]:underline`}>{label}</Link>
                ))}
                <button type="button" onClick={handleLogout} className={`${LINK} px-3`}>Sign out</button>
              </div>

              {/* Phone: every link lives in one menu so nothing is pushed off-screen */}
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-expanded={menuOpen}
                aria-controls="mobile-menu"
                aria-label={menuOpen ? "Close menu" : "Open menu"}
                className="lg:hidden grid h-11 w-11 place-items-center rounded text-ink"
              >
                {menuOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
              </button>
            </>
          ) : (
            <>
              <Link href="/verify" className="hidden sm:inline-flex min-h-11 items-center px-3 text-soft hover:text-ink transition-colors">Check a degree</Link>
              <Link href="/login" className="inline-flex min-h-11 items-center px-3 text-soft hover:text-ink transition-colors">Sign in</Link>
              <Link href="/register" className="hidden min-[370px]:inline-flex min-h-11 items-center rounded-[3px] bg-ink px-4 text-paper transition-transform duration-150 active:scale-[0.97]">Register</Link>
            </>
          )}
        </nav>
      </div>

      {user && menuOpen && (
        <ul id="mobile-menu" className="lg:hidden border-t border-rule px-[max(5vw,20px)] pb-3 text-[17px]">
          {links.map(({ href, label }) => (
            <li key={href} className="border-b border-rule">
              <Link href={href} aria-current={here(href) ? "page" : undefined} className={`${LINK} min-h-[52px] aria-[current=page]:text-ink aria-[current=page]:font-medium`}>{label}</Link>
            </li>
          ))}
          <li><button type="button" onClick={handleLogout} className={`${LINK} min-h-[52px] w-full`}>Sign out</button></li>
        </ul>
      )}
    </header>
  );
}
