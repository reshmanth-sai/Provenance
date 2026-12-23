"use client";

import React from "react";
import { Shield, Zap, Lock, Database } from "lucide-react";

const RIBBON_ITEMS_A = [
  { label: "EVENT #429", desc: "DEGREE // ISSUER_CONFIRMED", hash: "0xa4f89d81", ok: true },
  { label: "CONTENT_HASH", desc: "SHA256: 0xe3b0c442", hash: "0x89ab12cd", ok: true },
  { label: "CHAIN_AUDIT", desc: "PREV_HASH // LINKED", hash: "0x15f4e902", ok: true },
  { label: "EVENT #428", desc: "CERTIFICATE // VERIFIED", hash: "0xf2c4e6a8", ok: true },
  { label: "FORENSIC_GAP", desc: "EXIF_SCRUBBED // CLEAN", hash: "0x77b899cc", ok: true },
  { label: "EVENT #427", desc: "DIPLOMA // REVOKED", hash: "0x9b8a7c6d", ok: true },
  { label: "LEDGER", desc: "APPEND_ONLY", hash: "0x442200fe", ok: true },
];

const RIBBON_ITEMS_B = [
  { label: "PUBLIC_VERIFY", desc: "NO_EMAIL_SHOWN", tag: "PRIVACY" },
  { label: "PHASH_MATCH", desc: "HAMMING_DIST: 0 // 100%", tag: "FORENSICS" },
  { label: "TAMPER_DEFENSE", desc: "1-BIT_CASCADE_DETECTION", tag: "CRYPTOGRAPHY" },
  { label: "REVIEW", desc: "HUMAN_DECIDES", tag: "PROCESS" },
  { label: "SECURITY_MESH", desc: "ADVISORY_ROW_LOCKS // ACTIVE", tag: "LEDGER" },
  { label: "QR_CODE", desc: "LINKS_TO_VERIFY_PAGE", tag: "SHARING" },
];

export default function KineticRibbon() {
  return (
    <div className="py-6 border-b border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-obsidian-surface/60 overflow-hidden space-y-3 transition-colors duration-300">
      {/* Top Track: Forward Velocity */}
      <div className="flex select-none overflow-hidden whitespace-nowrap mask-gradient">
        <div className="flex animate-marquee shrink-0 items-center gap-6">
          {RIBBON_ITEMS_A.map((item, idx) => (
            <div
              key={`a-${idx}`}
              className="inline-flex items-center gap-3 px-4 py-2 rounded-lg bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 text-xs font-mono shadow-sm dark:shadow-none"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-phosphor" />
              <span className="font-bold text-slate-900 dark:text-white tracking-wider">{item.label}</span>
              <span className="text-slate-600 dark:text-slate-400 font-normal">{item.desc}</span>
              <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">{item.hash}</span>
            </div>
          ))}
        </div>
        <div className="flex animate-marquee shrink-0 items-center gap-6" aria-hidden="true">
          {RIBBON_ITEMS_A.map((item, idx) => (
            <div
              key={`a-dup-${idx}`}
              className="inline-flex items-center gap-3 px-4 py-2 rounded-lg bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 text-xs font-mono shadow-sm dark:shadow-none"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-phosphor" />
              <span className="font-bold text-slate-900 dark:text-white tracking-wider">{item.label}</span>
              <span className="text-slate-600 dark:text-slate-400 font-normal">{item.desc}</span>
              <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">{item.hash}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Track: Reverse Velocity */}
      <div className="flex select-none overflow-hidden whitespace-nowrap">
        <div className="flex animate-marquee-reverse shrink-0 items-center gap-6">
          {RIBBON_ITEMS_B.map((item, idx) => (
            <div
              key={`b-${idx}`}
              className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-lg bg-white/70 dark:bg-white/[0.02] border border-slate-200 dark:border-white/5 text-[11px] font-mono text-slate-600 dark:text-slate-400 shadow-sm dark:shadow-none"
            >
              <span className="text-emerald-600 dark:text-phosphor/80 font-bold">{item.tag} //</span>
              <span className="text-slate-800 dark:text-slate-300">{item.label}:</span>
              <span className="text-slate-500">{item.desc}</span>
            </div>
          ))}
        </div>
        <div className="flex animate-marquee-reverse shrink-0 items-center gap-6" aria-hidden="true">
          {RIBBON_ITEMS_B.map((item, idx) => (
            <div
              key={`b-dup-${idx}`}
              className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-lg bg-white/70 dark:bg-white/[0.02] border border-slate-200 dark:border-white/5 text-[11px] font-mono text-slate-600 dark:text-slate-400 shadow-sm dark:shadow-none"
            >
              <span className="text-emerald-600 dark:text-phosphor/80 font-bold">{item.tag} //</span>
              <span className="text-slate-800 dark:text-slate-300">{item.label}:</span>
              <span className="text-slate-500">{item.desc}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
