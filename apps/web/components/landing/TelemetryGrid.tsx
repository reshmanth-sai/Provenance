"use client";

import React from "react";
import { Cpu, ShieldCheck, Zap, Lock } from "lucide-react";

const METRICS = [
  {
    num: "1 Link",
    label: "Public Verification",
    subtext: "Anyone can check a credential's status from its link or QR code, with no account needed.",
    icon: Zap,
  },
  {
    num: "256-Bit",
    label: "SHA-256 Hashing",
    subtext: "Every issued, verified or revoked credential is hashed into its institution's chain.",
    icon: Lock,
  },
  {
    num: "Every",
    label: "Edit Detected",
    subtext: "Changing a recorded event changes its SHA-256 hash, so the chain check flags it.",
    icon: ShieldCheck,
  },
  {
    num: "Issuer",
    label: "Confirmed, Not Guessed",
    subtext: "Document checks only flag things for a human. Only the institution can mark a credential verified.",
    icon: Cpu,
  },
];

export default function TelemetryGrid() {
  return (
    <section id="architecture" className="py-24 px-4 sm:px-6 lg:px-8 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-obsidian-surface/40 transition-colors duration-300">
      <div className="max-w-7xl mx-auto space-y-16">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-slate-200 dark:border-white/10 pb-8">
          <div className="space-y-3 max-w-2xl">
            <span className="text-[11px] font-mono uppercase tracking-widest text-emerald-600 dark:text-phosphor font-semibold">
              TELEMETRY & CRYPTOGRAPHIC ASSURANCE
            </span>
            <h2 className="text-3xl sm:text-5xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight">
              Engineered for Absolute Trust.
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
              Not a vague promise. Provenance replaces reputational assumptions with mathematical guarantees.
            </p>
          </div>
          <div className="text-xs font-mono text-slate-500">
            HOW THE CHECKS WORK
          </div>
        </div>

        {/* 4 Brutalist Metric Cells */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-white/10 border border-slate-200 dark:border-white/10 rounded-2xl bg-white dark:bg-obsidian-card/60 shadow-xl shadow-slate-900/5 dark:shadow-2xl backdrop-blur-xl overflow-hidden">
          {METRICS.map((metric, i) => {
            const Icon = metric.icon;
            return (
              <div key={i} className="p-8 space-y-4 hover:bg-slate-50/80 dark:hover:bg-white/[0.02] transition-colors">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-slate-500">0{i + 1} // PROTOCOL</span>
                  <Icon className="w-4 h-4 text-emerald-600 dark:text-phosphor" />
                </div>
                <div className="space-y-2">
                  <p className="text-4xl sm:text-5xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight">
                    {metric.num}
                  </p>
                  <p className="text-sm font-mono font-semibold text-slate-800 dark:text-slate-200">{metric.label}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{metric.subtext}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
