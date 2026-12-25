"use client";

import { Moon, Sun } from "lucide-react";

/** Light / dark switch. The choice is kept on this phone or computer (the default follows its own setting). */
export function ThemeToggle() {
  function toggle() {
    const dark = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", dark);
    try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch { /* private mode: the switch still works for this visit */ }
  }
  return (
    <button type="button" onClick={toggle} aria-label="Switch light / dark theme" title="Light / dark theme"
      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-600 transition hover:text-brand">
      <Sun className="hidden h-[18px] w-[18px] dark:block" aria-hidden />
      <Moon className="h-[18px] w-[18px] dark:hidden" aria-hidden />
    </button>
  );
}
