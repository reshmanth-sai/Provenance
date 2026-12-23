"use client";

import React from "react";
import { usePathname } from "next/navigation";
import VerifyEmailBanner from "./VerifyEmailBanner";

export default function LayoutContent({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isLanding = pathname === "/";

  if (isLanding) {
    return <main className="flex-1 w-full overflow-x-clip">{children}</main>;
  }

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <VerifyEmailBanner />
      {children}
    </main>
  );
}
