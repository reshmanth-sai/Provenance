"use client";

import React, { useEffect, useState } from "react";
import { Download, FileText, ZoomIn, ZoomOut } from "lucide-react";
import { useAuth } from "../context/AuthContext";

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
  const button = "inline-flex items-center gap-1 min-h-11 px-2 text-xs font-semibold text-accent hover:underline";

  return (
    <div className="lg:col-span-6 bg-surface-card rounded-2xl border border-gray-200 shadow-sm p-4 flex flex-col space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-gray-100 pb-1">
        <h2 className="flex items-center gap-2 text-xs font-bold text-gray-700">
          <FileText className="w-4 h-4 text-accent" aria-hidden="true" />
          <span>Candidate Uploaded Document</span>
        </h2>
        {available && (
          <div className="flex items-center">
            {asImages && (
              <button type="button" onClick={() => setZoomed(!zoomed)} aria-pressed={zoomed} className={button}>
                {zoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                <span>{zoomed ? "Fit width" : "Zoom in"}</span>
              </button>
            )}
            <button type="button" onClick={download} className={button}>
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>
        )}
      </div>

      {doc?.pageCount != null && pages > 0 && doc.pageCount > pages && (
        <p role="status" className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
          This document has {doc.pageCount} pages. Only the first {pages} are shown here; download it to see the rest.
        </p>
      )}

      {message ? (
        <div className="min-h-[300px] bg-gray-100 rounded-xl border border-gray-200 flex items-center justify-center p-4">
          <p className="text-xs text-gray-500" role="status">{message}</p>
        </div>
      ) : asImages ? (
        <div tabIndex={0} role="region" aria-label="Document pages" className="max-h-[80vh] overflow-auto bg-gray-100 rounded-xl border border-gray-200 p-2 space-y-2">
          {urls.map((url, i) => (
            // A blob: URL cannot go through the Next image optimizer.
            // eslint-disable-next-line @next/next/no-img-element
            <img key={url} src={url} alt={pages ? `Page ${i + 1} of ${doc!.pageCount}` : "Uploaded document"} className={`block rounded ${zoomed ? "w-[250%] max-w-none" : "w-full"}`} />
          ))}
        </div>
      ) : (
        // The PDF could not be turned into images, or was uploaded before that existed.
        <iframe src={urls[0]} title="Candidate uploaded document" className="w-full min-h-[500px] border border-gray-200 rounded-xl" />
      )}
    </div>
  );
}
