"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { ShieldCheck, Cpu, ArrowRight, FileCheck, CheckCircle2, Lock, Zap } from "lucide-react";

interface SamplePreset {
  id: string;
  name: string;
  issuer: string;
  degree: string;
  hash: string;
  blockHeight: number;
}

const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: "demo-msc-2024",
    name: "Master of Science (demo)",
    issuer: "Northbridge Institute of Technology",
    degree: "Computer Science & AI",
    hash: "a4f89d81e3a6c2f901b74c5d8e9f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f",
    blockHeight: 412,
  },
  {
    id: "demo-postdoc-2023",
    name: "Postdoctoral Fellowship (demo)",
    issuer: "Westmere University",
    degree: "Genomics & Bio-Informatics",
    hash: "f2c4e6a8d0b2c4e6a8d0b2c4e6a8d0b2c4e6a8d0b2c4e6a8d0b2c4e6a8d0b2c4",
    blockHeight: 418,
  },
  {
    id: "demo-bcl-2025",
    name: "Bachelor of Civil Law (demo)",
    issuer: "Ashcombe College of Law",
    degree: "International Jurisprudence",
    hash: "9b8a7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b",
    blockHeight: 423,
  },
];

export default function HeroTerminal() {
  const router = useRouter();
  const [selectedPreset, setSelectedPreset] = useState<SamplePreset>(SAMPLE_PRESETS[0]);
  const [activeHash, setActiveHash] = useState(SAMPLE_PRESETS[0].hash);
  const [computeTime, setComputeTime] = useState<number | null>(null);
  const [isComputing, setIsComputing] = useState(false);
  const [customInput, setCustomInput] = useState("");
  const [isTampered, setIsTampered] = useState(false);

  // Live in-browser WebCrypto hash calculation
  const handleFileDrop = async (e: React.DragEvent<HTMLDivElement> | React.ChangeEvent<HTMLInputElement>) => {
    let file: File | null = null;
    if ("dataTransfer" in e && e.dataTransfer.files.length > 0) {
      e.preventDefault();
      file = e.dataTransfer.files[0];
    } else if ("target" in e && e.target instanceof HTMLInputElement && e.target.files && e.target.files.length > 0) {
      file = e.target.files[0];
    }

    if (!file) return;

    setIsComputing(true);
    const start = performance.now();

    try {
      const buffer = await file.arrayBuffer();
      const digestBuffer = await window.crypto.subtle.digest("SHA-256", buffer);
      const hashArray = Array.from(new Uint8Array(digestBuffer));
      const hashHex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

      const elapsed = performance.now() - start;
      setComputeTime(parseFloat(elapsed.toFixed(2)));
      setActiveHash(hashHex);
      setSelectedPreset({
        id: "custom-upload",
        name: file.name,
        issuer: "Self-Uploaded Document File",
        degree: `${(file.size / 1024).toFixed(1)} KB • In-Memory Buffer`,
        hash: hashHex,
        blockHeight: 429,
      });
      setIsTampered(false);
    } catch (err) {
      console.error("Local hash error:", err);
    } finally {
      setIsComputing(false);
    }
  };

  const handleSelectPreset = (preset: SamplePreset) => {
    setIsComputing(true);
    setTimeout(() => {
      setSelectedPreset(preset);
      setActiveHash(preset.hash);
      setComputeTime(null); // presets are precomputed; only a real local hash gets a timing
      setIsComputing(false);
      setIsTampered(false);
    }, 180);
  };

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Presets are illustrative only; only a real ID the user typed is looked up.
    const query = customInput.trim();
    if (query) router.push(`/verify/${encodeURIComponent(query)}`);
  };

  return (
    <section className="relative pt-24 pb-20 px-4 sm:px-6 lg:px-8 border-b border-slate-200 dark:border-white/10 overflow-hidden bg-slate-50/50 dark:bg-obsidian transition-colors duration-300">
      {/* Ambient background glow */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[700px] h-[350px] bg-emerald-500/5 dark:bg-phosphor/5 blur-[120px] rounded-full pointer-events-none" />

      <div className="max-w-7xl mx-auto space-y-16">
        {/* Architectural Metadata Bar */}
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/10 pb-4"
        >
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 text-emerald-600 dark:text-phosphor font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-phosphor animate-ping" />
              <span>DEMO DATA</span>
            </span>
            <span className="text-slate-300 dark:text-white/20">/</span>
            <span>PER-INSTITUTION HASH CHAIN</span>
          </div>

          <div className="flex items-center gap-4 text-slate-500">
            <span>SHA-256</span>
            <span className="hidden sm:inline">ISSUER-CONFIRMED</span>
          </div>
        </motion.div>

        {/* Viewport-Dominating Editorial Headline */}
        <div className="space-y-6 max-w-5xl">
          <motion.h1
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
            className="text-4xl sm:text-6xl lg:text-7xl font-display font-extrabold tracking-tighter text-slate-900 dark:text-white leading-[1.05]"
          >
            MATHEMATICAL TRUTH. <br />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-slate-900 via-slate-700 to-slate-500 dark:from-slate-200 dark:via-slate-400 dark:to-slate-600">
              ZERO INSTITUTIONAL DOUBT.
            </span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="text-base sm:text-xl text-slate-600 dark:text-slate-400 max-w-3xl font-normal leading-relaxed"
          >
            Provenance pairs automated document checks with a per-issuer, append-only SHA-256
            hash chain. Credentials are marked verified only when the issuing institution confirms them, and
            every decision is recorded in that institution's chain.
          </motion.p>
        </div>

        {/* Interactive Cryptographic Laboratory Terminal */}
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-2xl bg-white dark:bg-obsidian-card/90 border border-slate-200 dark:border-white/10 shadow-2xl shadow-slate-900/5 dark:shadow-2xl backdrop-blur-2xl overflow-hidden"
        >
          {/* Terminal Titlebar */}
          <div className="px-5 py-3.5 bg-slate-100 dark:bg-obsidian-elevated/70 border-b border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
              <span className="ml-2 text-slate-800 dark:text-slate-300 font-semibold tracking-wide">
                WEB_CRYPTO_INTEGRITY_LAB // v2.4
              </span>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1 text-emerald-600 dark:text-phosphor font-medium">
                <Zap className="w-3 h-3" />
                <span>{computeTime === null ? "DEMO PRESET" : `HASHED IN ${computeTime}ms`}</span>
              </span>
              <span>•</span>
              <span>ALGO: SHA-256</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-white/10">
            {/* Left Control Panel: Presets & Live Dropzone */}
            <div className="lg:col-span-5 p-6 space-y-6 bg-slate-50/70 dark:bg-obsidian/40">
              <div className="space-y-3">
                <label className="text-[11px] font-mono uppercase tracking-widest text-slate-600 dark:text-slate-400 font-semibold flex items-center justify-between">
                  <span>Sample Credential Records</span>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500">ONE-CLICK AUDIT</span>
                </label>

                <div className="space-y-2">
                  {SAMPLE_PRESETS.map((preset) => {
                    const isSelected = selectedPreset.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        onClick={() => handleSelectPreset(preset)}
                        data-cursor="AUDIT"
                        className={`w-full text-left p-3 rounded-xl border transition-all flex items-center justify-between ${
                          isSelected
                            ? "bg-white dark:bg-white/[0.08] border-emerald-500/50 dark:border-phosphor/40 text-slate-900 dark:text-white shadow-sm ring-1 ring-emerald-500/20"
                            : "bg-white/80 dark:bg-white/[0.02] border-slate-200 dark:border-white/5 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-white/15 hover:text-slate-900 dark:hover:text-slate-200"
                        }`}
                      >
                        <div className="space-y-0.5">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">{preset.name}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">{preset.issuer}</p>
                        </div>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300">
                          #{preset.blockHeight}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* In-Browser Document Dropzone */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleFileDrop}
                data-cursor="DROP"
                className="relative border border-dashed border-slate-300 dark:border-white/20 hover:border-emerald-600 dark:hover:border-phosphor/60 rounded-xl p-6 text-center transition-colors bg-white dark:bg-white/[0.01] hover:bg-emerald-50/50 dark:hover:bg-phosphor/[0.02] group cursor-pointer"
              >
                <input
                  type="file"
                  onChange={handleFileDrop}
                  className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  aria-label="Upload document to hash locally"
                />
                <div className="space-y-2 pointer-events-none">
                  <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 mx-auto flex items-center justify-center text-slate-600 dark:text-slate-300 group-hover:text-emerald-600 dark:group-hover:text-phosphor transition-colors">
                    <FileCheck className="w-4 h-4" />
                  </div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Drop any diploma / PDF here to hash locally
                  </p>
                  <p className="text-[10px] font-mono text-slate-500">
                    100% In-Browser WebCrypto • Zero Bytes Dispatched to Cloud
                  </p>
                </div>
              </div>
            </div>

            {/* Right Display Panel: Raw Digest and Chain Verification */}
            <div className="lg:col-span-7 p-6 sm:p-8 space-y-6 flex flex-col justify-between">
              <div className="space-y-5">
                {/* Status Banner */}
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono uppercase tracking-widest text-slate-500 dark:text-slate-400 font-semibold">
                    Cryptographic State Vector
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-phosphor" />
                    <span className="text-xs font-mono font-semibold text-emerald-600 dark:text-phosphor">
                      {isComputing
                        ? "COMPUTING_DIGEST..."
                        : selectedPreset.id === "custom-upload"
                          ? "HASHED LOCALLY · NOT CHECKED AGAINST ANY CHAIN"
                          : "DEMO ENTRY"}
                    </span>
                  </div>
                </div>

                {/* SHA-256 Hash Digest */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    <span>Document SHA-256 Digest</span>
                    <span className="text-emerald-600 dark:text-phosphor font-semibold">256-BIT CHECKSUM</span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-900 dark:bg-obsidian-surface border border-slate-800 dark:border-white/10 font-mono text-xs text-slate-200 break-all select-all flex items-center justify-between gap-2 shadow-inner">
                    <span className={isComputing ? "opacity-40 animate-pulse" : "text-emerald-400"}>
                      {activeHash}
                    </span>
                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </div>
                </div>

                {/* Ledger position and issuer */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-obsidian-surface border border-slate-200 dark:border-white/10 space-y-1">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase">Target Ledger Leaf</span>
                    <p className="text-slate-900 dark:text-slate-200 truncate font-semibold">
                      {selectedPreset.id === "custom-upload" ? "Not on a chain" : `Entry #${selectedPreset.blockHeight}`}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">{selectedPreset.name}</p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-obsidian-surface border border-slate-200 dark:border-white/10 space-y-1">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase">Issuing Authority</span>
                    <p className="text-slate-900 dark:text-slate-200 truncate font-semibold">
                      {selectedPreset.issuer}
                    </p>
                    <p className="text-[11px] text-emerald-600 dark:text-phosphor flex items-center gap-1 font-medium">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Sample record</span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Direct Verification Gateway */}
              <form
                onSubmit={handleVerifySubmit}
                className="pt-4 border-t border-slate-200 dark:border-white/10 flex flex-col sm:flex-row gap-3"
              >
                <div className="relative flex-1">
                  <input
                    type="text"
                    placeholder="Paste a credential ID to verify..."
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    className="w-full px-4 py-3 bg-slate-50 dark:bg-white/[0.04] text-xs font-mono text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 border border-slate-200 dark:border-white/15 rounded-xl focus:outline-none focus:border-emerald-600 dark:focus:border-phosphor transition-all"
                  />
                </div>
                <button
                  type="submit"
                  data-cursor="OPEN"
                  className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 dark:bg-phosphor dark:hover:bg-emerald-400 text-white dark:text-obsidian font-semibold text-xs font-mono uppercase tracking-wider rounded-xl transition-all shadow-lg shadow-emerald-600/20 dark:shadow-phosphor/20 flex items-center justify-center gap-2 group"
                >
                  <span>Verify</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                </button>
              </form>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
