import type { User } from "../context/AuthContext";

/** Where a signed-in user starts. Staff and admins finish signing in with a passkey first. */
export function homeFor(user: User): string {
  if (user.needsPasskey) return "/passkey";
  if (user.role === "issuer_staff") return "/issuer/queue";
  if (user.role === "platform_admin") return "/admin";
  return user.hasKeys ? "/keys" : "/dashboard";
}

/** Pages only a signed-in user sees. They carry the app menu, and leave room for it before we know who is here. */
export const isAppPage = (pathname: string) => /^\/(dashboard|keys|issuer|admin|security)(\/|$)/.test(pathname);
