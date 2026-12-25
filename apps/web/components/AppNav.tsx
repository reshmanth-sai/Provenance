"use client";

import React, { useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, Braces, ChartColumn, Ellipsis, FilePlus, GraduationCap, Inbox, KeyRound, Landmark, LayoutDashboard, ScrollText, ShieldCheck, Stamp, UserRound, Users, type LucideIcon } from "lucide-react";
import { useAuth, type User } from "../context/AuthContext";
import s from "./app-nav.module.css";

// The first four fit in the phone's tab bar; the rest wait behind More.
const TABS = 4;
const LINKS: Record<User["role"], Array<[href: string, label: string, icon: LucideIcon]>> = {
  candidate: [
    ["/dashboard", "Your degrees", GraduationCap],
    ["/dashboard/upload", "Add a degree", FilePlus],
    ["/dashboard/profile", "Public page", UserRound],
    ["/dashboard/privacy", "Privacy", ShieldCheck],
  ],
  issuer_staff: [
    ["/issuer/queue", "Requests", Inbox],
    ["/issuer/issue", "Issue", Stamp],
    ["/issuer/credentials", "Degrees", GraduationCap],
    ["/issuer/overview", "Overview", ChartColumn],
    ["/issuer/chain", "Record", BookOpen],
    ["/issuer/team", "Team", Users],
    ["/security", "Security", KeyRound],
  ],
  platform_admin: [
    ["/admin", "Overview", LayoutDashboard],
    ["/admin/institutions", "Institutions", Landmark],
    ["/admin/users", "People", Users],
    ["/admin/audit-log", "Log", ScrollText],
    ["/security", "Security", KeyRound],
  ],
};
const KEYS: (typeof LINKS)["candidate"] = [["/keys", "Keys", Braces]];
const ROLES: Record<User["role"], string> = { candidate: "Graduate", issuer_staff: "Institution staff", platform_admin: "Administrator" };

/** The signed-in menu: a column on the left of a wide screen, a tab bar within thumb's reach on a phone. */
export default function AppNav() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const more = useRef<HTMLDialogElement>(null);
  if (!user) return null;

  // Graduates never need the keys page, so only accounts that use it see it in the menu.
  const employer = user.role === "candidate" && (user.hasKeys || pathname === "/keys");
  const links = user.needsPasskey ? [] : employer ? [...KEYS, ...LINKS.candidate] : LINKS[user.role];
  // A request being reviewed still belongs to Requests; /dashboard and /admin have their own sub-pages in the menu.
  const current = (href: string) => (pathname === href || (["/issuer/queue", "/issuer/issue"].includes(href) && pathname.startsWith(`${href}/`)) ? "page" : undefined);
  const rest = links.slice(TABS);
  const signOut = () => {
    more.current?.close();
    logout().then(() => router.push("/login"));
  };
  const account = (
    <div className={s.account}>
      <p>{user.email}<span>{employer ? "Employer" : ROLES[user.role]}</span></p>
      <button type="button" onClick={signOut}>Sign out</button>
    </div>
  );

  return (
    <>
      <nav aria-label="Main" className={s.nav}>
        <ul>
          {links.map(([href, label, Icon], i) => (
            <li key={href} className={i < TABS ? undefined : s.later}>
              <Link href={href} aria-current={current(href)}><Icon aria-hidden="true" strokeWidth={1.5} />{label}</Link>
            </li>
          ))}
          <li className={s.more}>
            <button type="button" aria-haspopup="dialog" data-current={rest.some(([href]) => current(href)) || undefined} onClick={() => more.current?.showModal()}>
              <Ellipsis aria-hidden="true" strokeWidth={1.5} />More
            </button>
          </li>
        </ul>
        {account}
      </nav>

      {/* The sheet fills the dialog, so a click that lands on the dialog itself was on the dimmed page behind. */}
      <dialog ref={more} aria-label="More" className={s.sheet} onClick={(e) => e.target === e.currentTarget && more.current?.close()}>
        <div>
          {rest.length > 0 && (
            <ul>
              {rest.map(([href, label, Icon]) => (
                <li key={href}><Link href={href} aria-current={current(href)} onClick={() => more.current?.close()}><Icon aria-hidden="true" strokeWidth={1.5} />{label}</Link></li>
              ))}
            </ul>
          )}
          {account}
          <button type="button" onClick={() => more.current?.close()} className={s.close}>Close</button>
        </div>
      </dialog>
    </>
  );
}
