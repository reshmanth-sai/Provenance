import React from "react";
import Link from "next/link";
import { useAuth } from "../context/AuthContext";
import { AlertCircle, CheckCircle2, ShieldCheck } from "lucide-react";

export const inputClass =
  "w-full px-3 py-2 bg-surface border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent";
export const buttonClass =
  "w-full py-2.5 bg-accent hover:bg-accent-hover text-white text-sm font-semibold rounded-lg shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50";

/** Frame shared by the emailed-link pages: title, result message, form, link back to sign in. */
export default function AuthCard({
  title,
  description,
  error,
  success,
  children,
}: {
  title: string;
  description: string;
  error?: string | null;
  success?: string | null;
  children?: React.ReactNode;
}) {
  const { user } = useAuth();
  return (
    <div className="max-w-md mx-auto my-12 p-8 bg-surface-card rounded-2xl border border-gray-200 shadow-sm space-y-6">
      <div className="text-center space-y-2">
        <div className="w-12 h-12 rounded-2xl bg-accent-light text-accent flex items-center justify-center mx-auto">
          <ShieldCheck className="w-7 h-7" />
        </div>
        <h1 className="text-2xl font-extrabold text-primary">{title}</h1>
        <p className="text-xs text-gray-500">{description}</p>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
          <span>{error}</span>
        </div>
      )}
      {success ? (
        <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      ) : (
        children
      )}

      {!user && (
        <div className="text-center text-xs text-gray-500 pt-2 border-t border-gray-100">
          <Link href="/login" className="text-accent font-semibold hover:underline">
            Go to sign in
          </Link>
        </div>
      )}
    </div>
  );
}
