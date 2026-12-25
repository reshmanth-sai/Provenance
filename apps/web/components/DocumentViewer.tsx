"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { Notice, s } from "./register";

export interface ViewerDocument {
  originalMimeType: string;
  previewKeys: string[];
  pageCount: number | null;
  filesDeletedAt: string | null;
}

// Anything else (e.g. text/html) could run script in our origin.
const SAFE_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];

/**
 * Shows a candidate's document as images. Files are fetched with the Authorization header and shown from
 * blob: URLs, so the access token never appears in a URL, log or browser history.
 */
export default function DocumentViewer({ requestId, document: doc }: { requestId: string; document?: ViewerDocument }) {
  const { apiFetch } = useAuth();
  const [urls, setUrls] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  const base = `/issuer/verification-requests/${requestId}`;
  const pages = doc?.previewKeys.length ?? 0;
  const isPdf = doc?.originalMimeType === "application/pdf";
  const available = !!doc && !doc.filesDeletedAt;

  const fetchUrl = async (path: string) => {
    const res = await apiFetch(path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = await res.blob();
    const type = raw.type.split(";")[0].trim();
    if (!SAFE_TYPES.includes(type)) throw new Error(`Unexpected document type ${type || "unknown"}`);
    return URL.createObjectURL(new Blob([raw], { type }));
  };

  useEffect(() => {
    if (!available) return;
    const created: string[] = [];
    let cancelled = false;
    (async () => {
      const paths = pages ? Array.from({ length: pages }, (_, i) => `${base}/pages/${i + 1}`) : [`${base}/document`];
      for (const path of paths) {
        const url = await fetchUrl(path);
        created.push(url);
        if (cancelled) return URL.revokeObjectURL(url);
        setUrls([...created]);
      }
    })().catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
      created.forEach((url) => URL.revokeObjectURL(url));
    };
    // apiFetch is recreated when the token refreshes; the document only needs loading once per request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available, pages, base]);

  const download = async () => {
    try {
      const url = await fetchUrl(`${base}/document`);
      const link = window.document.createElement("a");
      link.href = url;
      link.download = "document";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setError(true);
    }
  };

  const message = !doc
    ? "No document is attached."
    : doc.filesDeletedAt
      ? `This file was deleted on ${new Date(doc.filesDeletedAt).toLocaleDateString()} because its retention period ended.`
      : error
        ? "The document could not be loaded."
        : urls.length === 0
          ? "Loading document…"
          : null;
  const asImages = pages > 0 || !isPdf;

  return (
    <div className={s.viewer}>
      <div>
        <h2>The document</h2>
        {available && (
          <div className={s.actions}>
            {asImages && <button type="button" onClick={() => setZoomed(!zoomed)} aria-pressed={zoomed} className={s.link}>{zoomed ? "Fit width" : "Zoom in"}</button>}
            <button type="button" onClick={download} className={s.link}>Download</button>
          </div>
        )}
      </div>

      {doc?.pageCount != null && pages > 0 && doc.pageCount > pages && (
        <Notice>This document has {doc.pageCount} pages. Only the first {pages} are shown here; download it to see the rest.</Notice>
      )}

      {message ? (
        <p className={s.blank} role="status">{message}</p>
      ) : asImages ? (
        <div tabIndex={0} role="region" aria-label="Document pages" data-zoomed={zoomed} className={s.sheets}>
          {urls.map((url, i) => (
            // A blob: URL cannot go through the Next image optimizer.
            // eslint-disable-next-line @next/next/no-img-element
            <img key={url} src={url} alt={pages ? `Page ${i + 1} of ${doc!.pageCount}` : "Uploaded document"} />
          ))}
        </div>
      ) : (
        // The PDF could not be turned into images, or was uploaded before that existed.
        <iframe src={urls[0]} title="Uploaded document" className={s.frame} />
      )}
    </div>
  );
}
