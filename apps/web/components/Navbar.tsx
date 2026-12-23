"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import ThemeToggle from "./ThemeToggle";
import {
  Shield, Search, LogOut, User as UserIcon, PlusCircle, LayoutDashboard, Menu, X,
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

export default function Navbar() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [searchId, setSearchId] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const isLanding = pathname === "/";
  const links = user && !user.needsPasskey ? ROLE_LINKS[user.role] ?? [] : [];

  // Close the phone menu whenever the route changes.
  useEffect(() => setMenuOpen(false), [pathname]);

  const handleLogout = () => {
    setMenuOpen(false);
    logout().then(() => router.push("/"));
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchId.trim()) {
      router.push(`/verify/${searchId.trim()}`);
      setSearchId("");
    }
  };

  return (
    <header className="sticky top-0 z-50 bg-white/85 dark:bg-obsidian/85 backdrop-blur-xl border-b border-slate-200 dark:border-white/10 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Brand Logo & Telemetry Indicator */}
        <div className="flex items-center gap-4 sm:gap-6">
          <Link href="/" className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-lg tracking-tight group">
            <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/15 flex items-center justify-center group-hover:border-phosphor/50 transition-colors">
              <Shield className="w-4 h-4 text-phosphor" />
            </div>
            <span className="font-display tracking-tight font-semibold">Provenance</span>
          </Link>

          {/* Cryptographic Node Status Pill */}
          <div className="hidden 2xl:flex items-center gap-2 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 text-[11px] font-mono text-slate-600 dark:text-slate-400">
            <span className="w-1.5 h-1.5 rounded-full bg-phosphor animate-pulse" />
            <span>SHA-256 hash chain</span>
          </div>

          {/* Role Badges for logged-in users */}
          {user && (
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono bg-phosphor/10 text-phosphor border border-phosphor/20 capitalize">
              {user.role.replace("_", " ")}
            </span>
          )}
        </div>

        {/* Global Quick Verifier Search */}
        <form onSubmit={handleSearch} className="hidden md:flex items-center relative flex-1 max-w-xs">
          <label htmlFor="globalSearchId" className="sr-only">Verify credential hash or ID</label>
          <input
            id="globalSearchId"
            name="globalSearchId"
            type="text"
            autoComplete="off"
            aria-label="Verify credential hash or ID"
            placeholder="Search credential hash / ID..."
            value={searchId}
            onChange={(e) => setSearchId(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs font-mono bg-slate-100 dark:bg-white/[0.04] text-slate-900 dark:text-slate-200 placeholder-slate-500 border border-slate-200 dark:border-white/10 rounded-lg focus:outline-none focus:border-phosphor focus:ring-1 focus:ring-phosphor transition-all"
          />
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 pointer-events-none" />
        </form>

        {/* Landing Page Quick Nav Anchor Links */}
        {isLanding && !user && (
          <div className="hidden xl:flex items-center gap-6 text-xs font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <a href="#architecture" className="hover:text-slate-900 dark:hover:text-white transition-colors">Architecture</a>
            <a href="#deconstruction" className="hover:text-slate-900 dark:hover:text-white transition-colors">3D Deconstruction</a>
            <a href="#tamper-engine" className="hover:text-slate-900 dark:hover:text-white transition-colors">Tamper Test</a>
          </div>
        )}

        {/* Navigation Links, Theme Toggle & Action Gateway */}
        <nav aria-label="Main" className="flex items-center gap-2 sm:gap-3 text-xs font-medium">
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
              <Link
                href="/login"
                className="px-3.5 py-2 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 rounded-lg font-mono transition-colors"
              >
                Sign In
              </Link>
              <Link
                href="/register"
                className="px-4 py-2 bg-slate-900 text-white dark:bg-white dark:text-obsidian hover:bg-slate-800 dark:hover:bg-slate-200 font-semibold rounded-lg shadow-sm font-mono tracking-tight transition-all"
              >
                Register
              </Link>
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
