"use client";

import React, { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import { isAppPage } from "../lib/home";
import { inEnglish, isHindi } from "../lib/words";
import AppNav from "./AppNav";
import nav from "./app-nav.module.css";
import VerifyEmailBanner from "./VerifyEmailBanner";

export default function LayoutContent({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const fullWidth = /^\/((verify|institutions|how-it-works|employers|privacy)(\/.*)?)?$/.test(inEnglish(pathname));
  // The API refuses these pages' data until the passkey step is done, so go there first.
  const blocked = !!user?.needsPasskey && /^\/(issuer|admin)(\/|$)/.test(pathname);
  useEffect(() => {
    if (blocked) router.replace("/passkey");
  }, [blocked, router]);

  const lang = isHindi(pathname) ? "hi" : "en";
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  useEffect(() => {
    if (process.env.NODE_ENV === "production") navigator.serviceWorker?.register("/sw.js").catch(() => {});
  }, []);

  if (fullWidth) {
    return <main className="flex-1 w-full overflow-x-clip">{children}</main>;
  }

  if (isAppPage(pathname)) {
    return (
      <div data-app className={nav.shell}>
        <AppNav />
        <main>
          <VerifyEmailBanner />
          {!blocked && children}
        </main>
      </div>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[calc(1280px+2*max(5vw,20px))] flex-1 px-[max(5vw,20px)] py-8">
      <VerifyEmailBanner />
      {!blocked && children}
    </main>
  );
}
