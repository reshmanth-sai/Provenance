"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../../context/AuthContext";
import { send } from "../../../lib/passkey";
import { Field, Notice, Page, Waiting, s, useLoad } from "../../../components/register";

const EMPTY = { name: "", publicUsername: "", headline: "", bio: "", avatarUrl: "" };
type Profile = { [K in keyof typeof EMPTY]: string | null } & { showName: boolean };

export default function CandidateProfileEditor() {
  const { apiFetch } = useAuth();
  // A new account has no profile yet, which is a normal, empty form.
  const { data, error, reload } = useLoad<{ profile: Profile | null }>("/candidate/profile", "candidate");
  const [form, setForm] = useState(EMPTY);
  const [showName, setShowName] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);

  const isNew = error?.status === 404;
  useEffect(() => {
    if (!data?.profile) return;
    const p = data.profile;
    setForm({ name: p.name ?? "", publicUsername: p.publicUsername ?? "", headline: p.headline ?? "", bio: p.bio ?? "", avatarUrl: p.avatarUrl ?? "" });
    setShowName(p.showName);
    setSaved(p.publicUsername);
  }, [data]);

  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      await send(apiFetch, "PUT", "/candidate/profile", {
        name: form.name.trim(),
        publicUsername: form.publicUsername.trim(),
        headline: form.headline.trim() || undefined,
        bio: form.bio.trim() || undefined,
        avatarUrl: form.avatarUrl.trim() || undefined,
        showName,
      });
      setSaved(form.publicUsername.trim().toLowerCase());
      setMessage({ text: "Saved." });
    } catch (err) {
      setMessage({ text: (err as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="Your public page" lede="Anyone with the link can see this, along with your confirmed degrees." narrow
      actions={saved && <Link href={`/u/${saved}`} className={s.plain}>See the page</Link>}>
      {!data && !isNew ? <Waiting error={error} retry={reload} /> : (
        <form onSubmit={save} className={s.form}>
          <Field id="fullName" label="Name" hint="As it appears on your degrees. We compare it with what you upload.">
            <input required maxLength={120} autoComplete="name" value={form.name} onChange={set("name")} />
          </Field>
          <Field id="publicUsername" label="Page address" hint={`${typeof window === "undefined" ? "" : window.location.host}/u/${form.publicUsername || "your-name"}. Letters, numbers, - and _.`}>
            <input required minLength={3} maxLength={30} autoComplete="off" autoCapitalize="none" spellCheck={false} value={form.publicUsername} onChange={set("publicUsername")} />
          </Field>
          <Field id="headline" label="One line about you (optional)"><input maxLength={200} value={form.headline} onChange={set("headline")} /></Field>
          <Field id="bio" label="More about you (optional)"><textarea rows={4} maxLength={2000} value={form.bio} onChange={set("bio")} /></Field>
          <Field id="avatarUrl" label="Link to a photo (optional)" hint="Must start with https://"><input type="url" value={form.avatarUrl} onChange={set("avatarUrl")} /></Field>
          <label className={s.tick}>
            <input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} aria-describedby="showName-hint" />
            <span>
              <b>Show my name when someone checks a degree</b>
              <small id="showName-hint">Anyone with the link to a confirmed degree sees the name your institution recorded for it, not the name above. Without it, they have to ask you.</small>
            </span>
          </label>
          <button type="submit" disabled={busy} className={s.button}>{busy ? "Saving…" : "Save"}</button>
          {message && <Notice tone={message.bad ? "bad" : "plain"}>{message.text}</Notice>}
        </form>
      )}
    </Page>
  );
}
