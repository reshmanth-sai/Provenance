"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { Page, s } from "../components/register";
import { reportError } from "../lib/report";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportError(error);
  }, [error]);

  return (
    <Page title="This page broke." lede="Something on our side went wrong while showing it. Trying again often works.">
      <div className={s.actions}>
        <button type="button" onClick={() => reset()} className={s.button}>Try again</button>
        <Link href="/" className={s.plain}>Go to the homepage</Link>
      </div>
    </Page>
  );
}
