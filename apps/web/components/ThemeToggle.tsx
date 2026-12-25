"use client";

import React, { useEffect, useState } from "react";
import { useTheme } from "../context/ThemeContext";
import { Sun, Moon } from "lucide-react";
import { usePathname } from "next/navigation";
import SHELL from "../lib/hi/shell";
import { english, hindi, isHindi } from "../lib/words";

export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const t = isHindi(usePathname()) ? hindi(SHELL) : english;
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    // Render a neutral placeholder with matching geometry during SSR to prevent hydration shifts
    return (
      <div className="h-11 w-11" aria-hidden="true" />
    );
  }

  const isDark = theme === "dark";
  const label = t(isDark ? "Switch to light mode" : "Switch to dark mode");

  return (
    <button
      onClick={toggleTheme}
      type="button"
      aria-label={label}
      title={label}
      className="grid h-11 w-11 place-items-center rounded-sm text-soft hover:text-ink transition-colors"
    >
      {isDark ? (
        <Sun className="w-4 h-4" />
      ) : (
        <Moon className="w-4 h-4" />
      )}
    </button>
  );
}
