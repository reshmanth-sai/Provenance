"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { send } from "../lib/passkey";
import { Notice, s } from "./register";

type State = "unknown" | "off" | "on" | "blocked" | "install" | "unavailable";

/** How a graduate hears back: always by email, and on this device if they want. */
export default function NotifyDevice({ email }: { email: string }) {
  const { apiFetch } = useAuth();
  const [state, setState] = useState<State>("unknown");
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = (sub: PushSubscription) => send(apiFetch, "PUT", "/candidate/push", sub.toJSON());

  useEffect(() => {
    (async () => {
      const { publicKey } = await send(apiFetch, "GET", "/candidate/push");
      if (!publicKey) return setState("unavailable");
      if (!("PushManager" in window && "Notification" in window && navigator.serviceWorker)) {
        // iPhones and iPads allow notifications only from a site on the Home Screen.
        return setState(/iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "install" : "unavailable");
      }
      setKey(publicKey);
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (Notification.permission === "denied") return setState("blocked");
      if (sub) await save(sub); // the server forgets devices after a password reset
      setState(sub ? "on" : "off");
    })().catch(() => setState("unavailable")); // emails still arrive
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const change = async (work: () => Promise<State>) => {
    setBusy(true);
    setError(null);
    try {
      setState(await work());
    } catch {
      setError("That didn’t work in this browser. You’ll still get the emails.");
    } finally {
      setBusy(false);
    }
  };

  const turnOn = () => change(async () => {
    const answer = await Notification.requestPermission();
    if (answer !== "granted") return answer === "denied" ? "blocked" : "off";
    await navigator.serviceWorker.register("/sw.js");
    const { pushManager } = await navigator.serviceWorker.ready;
    const sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    try {
      await save(sub);
    } catch (e) {
      await sub.unsubscribe();
      throw e;
    }
    return "on";
  });
  const turnOff = () => change(async () => {
    await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe();
    return "off";
  });

  if (state === "unknown") return null;
  return (
    <section className={s.section}>
      <h2>When an institution answers</h2>
      <p className={s.soft}>
        We email {email}.
        {state === "on" && " This device gets a notification too."}
        {state === "blocked" && " Notifications are blocked for this site. You can allow them in your browser’s settings."}
        {state === "install" && " To get notifications too, add this site to your Home Screen from the Share menu and open it from there."}
      </p>
      {(state === "off" || state === "on") && (
        <button type="button" disabled={busy} onClick={state === "on" ? turnOff : turnOn} className={state === "on" ? s.link : s.plain} style={{ marginTop: 16 }}>
          {state === "on" ? "Stop notifying this device" : "Notify this device too"}
        </button>
      )}
      {error && <div style={{ marginTop: 16 }}><Notice tone="bad">{error}</Notice></div>}
    </section>
  );
}
