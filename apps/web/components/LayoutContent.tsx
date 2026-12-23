"use client";

import React, { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import VerifyEmailBanner from "./VerifyEmailBanner";

export default function LayoutContent({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const isLanding = pathname === "/";
  // The API refuses these pages' data until the passkey step is done, so go there first.
  const blocked = !!user?.needsPasskey && /^\/(issuer|admin)(\/|$)/.test(pathname);
  useEffect(() => {
    if (blocked) router.replace("/passkey");
  }, [blocked, router]);

  if (isLanding) {
    return <main className="flex-1 w-full overflow-x-clip">{children}</main>;
  }

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <VerifyEmailBanner />
      {!blocked && children}
    </main>
  );
}
