"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import ThemeToggle from "./ThemeToggle";
import {
  LogOut, User as UserIcon, PlusCircle, LayoutDashboard, Menu, X,
  Inbox, FilePlus2, Users, KeyRound, Link2, UserPlus, Building2, ScrollText, type LucideIcon,
} from "lucide-react";

type NavLink = { href: string; label: string; Icon: LucideIcon };

const ROLE_LINKS: Record<string, NavLink[]> = {
  candidate: [
    { href: "/dashboard", label: "Dashboard", Icon: LayoutDashboard },
    { href: "/dashboard/upload", label: "Upload", Icon: PlusCircle },
    { href: "/dashboard/profile", label: "Profile", Icon: UserIcon },
  ],
  issuer_staff: [
    { href: "/issuer/queue", label: "Queue", Icon: Inbox },
    { href: "/issuer/issue", label: "Issue", Icon: FilePlus2 },
    { href: "/issuer/credentials", label: "Roster", Icon: Users },
    { href: "/issuer/chain", label: "Chain", Icon: Link2 },
    { href: "/issuer/team", label: "Team", Icon: UserPlus },
    { href: "/security", label: "Security", Icon: KeyRound },
  ],
  platform_admin: [
    { href: "/admin", label: "Overview", Icon: LayoutDashboard },
    { href: "/admin/institutions", label: "Institutions", Icon: Building2 },
    { href: "/admin/users", label: "Users", Icon: Users },
    { href: "/admin/audit-log", label: "Audit Log", Icon: ScrollText },
    { href: "/security", label: "Security", Icon: KeyRound },
  ],
};

const ROLE_NAMES: Record<string, string> = {
  candidate: "Graduate", issuer_staff: "Institution staff", platform_admin: "Administrator",
};

export default function Navbar() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const links = user && !user.needsPasskey ? ROLE_LINKS[user.role] ?? [] : [];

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
              <div className="hidden xl:flex items-center gap-1">
                {links.map(({ href, label, Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    aria-current={pathname === href ? "page" : undefined}
                    className="flex items-center gap-1.5 px-3 py-2 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 rounded-lg transition-colors aria-[current=page]:text-slate-900 dark:aria-[current=page]:text-white"
                  >
                    <Icon className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                ))}
                <button
                  onClick={handleLogout}
                  className="flex items-center gap-1.5 px-3 py-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 rounded-lg transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Logout</span>
                </button>
              </div>

              {/* Phone: every link and Logout live in one menu so nothing is pushed off-screen */}
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-expanded={menuOpen}
                aria-controls="mobile-menu"
                aria-label={menuOpen ? "Close menu" : "Open menu"}
                className="xl:hidden w-11 h-11 flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
              >
                {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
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
        <div id="mobile-menu" className="xl:hidden border-t border-slate-200 dark:border-white/10 bg-white dark:bg-obsidian px-4 py-3">
          <ul className="flex flex-col gap-1 text-sm font-medium">
            {links.map(({ href, label, Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={pathname === href ? "page" : undefined}
                  className="flex items-center gap-3 min-h-11 px-3 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 aria-[current=page]:bg-slate-100 dark:aria-[current=page]:bg-white/5"
                >
                  <Icon className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  {label}
                </Link>
              </li>
            ))}
            <li className="mt-1 pt-1 border-t border-slate-200 dark:border-white/10">
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-3 min-h-11 px-3 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                Logout
              </button>
            </li>
          </ul>
        </div>
      )}
    </header>
  );
}
