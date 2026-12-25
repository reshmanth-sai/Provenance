"use client";

import React from "react";
import Link from "next/link";
import { useAuth } from "../context/AuthContext";
import Seal from "./Seal";
import { Notice, s, useTitle } from "./register";

/** Frame for signing in, registering and the emailed-link pages: title, result, form, way back to sign in. */
export default function AuthCard({ title, description, error, success, wide, children }: {
  title: string;
  description: React.ReactNode;
  error?: string | null;
  success?: React.ReactNode;
  wide?: boolean;
  children?: React.ReactNode;
}) {
  const { user } = useAuth();
  useTitle(title);
  return (
    <div className={`${s.page} ${s.desk} ${wide ? s.wide : ""}`}>
      <div className={s.behind}><Seal hash="4f1d8a63b27ce90518d4730fa6c2be917a05e3489b6cf21d50847ea3c9f61b2e" /></div>
      <div className={s.entrance}>
        <h1>{title}</h1>
        <p className={s.lede}>{description}</p>
        {error && <Notice tone="bad">{error}</Notice>}
        {success ? <Notice>{success}</Notice> : children}
        {!user && title !== SIGN_IN && <Link href="/login" className={s.link}>Go to sign in</Link>}
      </div>
    </div>
  );
}

export const SIGN_IN = "Sign in";
