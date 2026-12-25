"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "./Language";
import s from "./register/register.module.css";

const CLOSED = "The camera is blocked for this site. Allow it in your browser’s settings, or paste the link instead.";

/** Reads a QR code with the camera. `read` says whether the code was one of ours. Pictures never leave the device. */
export default function Scan({ read }: { read: (text: string) => boolean }) {
  const t = useT();
  const [hasCamera, setHasCamera] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => setHasCamera(!!navigator.mediaDevices?.getUserMedia), []);
  if (!hasCamera) return null;
  return (
    <>
      <button type="button" className={s.link} onClick={() => setOpen(true)}>{t("Scan a QR code")}</button>
      {open && <Camera read={read} onClose={() => setOpen(false)} />}
    </>
  );
}

function Camera({ read, onClose }: { read: (text: string) => boolean; onClose: () => void }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [message, setMessage] = useState(t("Point the camera at the code on the certificate."));

  useEffect(() => {
    dialog.current?.showModal();
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer = 0;
    (async () => {
      const [{ BarcodeDetector }, camera] = await Promise.all([
        import("qr/decode.js"),
        navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } }).then((c) => (stream = c)),
      ]);
      const el = video.current;
      if (stopped || !el) return camera.getTracks().forEach((t) => t.stop());
      el.srcObject = camera;
      await el.play();
      const detector = new BarcodeDetector({ formats: ["qr_code"] });
      const look = async () => {
        const [code] = await detector.detect(el).catch(() => []);
        if (stopped) return;
        if (code && read(code.rawValue)) return dialog.current?.close();
        if (code) setMessage(t("That code isn’t from Provenance. Try the one on the certificate."));
        timer = window.setTimeout(look, 150);
      };
      look();
    })().catch((e: Error) => {
      if (!stopped) setMessage(e.name === "NotAllowedError" ? t(CLOSED) : t("The camera couldn’t be started. Paste the link instead."));
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // The camera starts once per opening; `read` only needs the router, and neither that nor the language changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <dialog ref={dialog} className={s.dialog} aria-label={t("Scan a QR code")} onClose={onClose}>
      <h2>{t("Scan a QR code")}</h2>
      <video ref={video} muted playsInline className={s.camera} />
      <p role="status">{message}</p>
      <div className={s.actions}><button type="button" className={s.plain} onClick={() => dialog.current?.close()}>{t("Cancel")}</button></div>
    </dialog>
  );
}
