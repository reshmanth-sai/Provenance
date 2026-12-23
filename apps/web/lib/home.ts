import type { User } from "../context/AuthContext";

/** Where a signed-in user starts. Staff and admins finish signing in with a passkey first. */
export function homeFor(user: User): string {
  if (user.needsPasskey) return "/passkey";
  if (user.role === "issuer_staff") return "/issuer/queue";
  return user.role === "platform_admin" ? "/admin" : "/dashboard";
}
