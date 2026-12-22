"use client";

import { SunMoon } from "lucide-react";
import { THEME_COOKIE, type Theme } from "@/lib/theme";

const ONE_YEAR = 365 * 24 * 60 * 60;

export function ThemeToggle() {
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Switch between light and dark theme"
      className="grid size-11 place-items-center rounded-xl text-muted transition-colors hover:text-ink"
    >
      <SunMoon aria-hidden className="size-5" />
    </button>
  );
}

function toggleTheme() {
  const root = document.documentElement;
  const system: Theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  const next: Theme = (root.dataset.theme ?? system) === "dark" ? "light" : "dark";

  // Landing back on the device's own setting clears the choice, so the page follows it again.
  const followsSystem = next === system;
  if (followsSystem) delete root.dataset.theme;
  else root.dataset.theme = next;
  const maxAge = followsSystem ? 0 : ONE_YEAR;
  document.cookie = `${THEME_COOKIE}=${next}; Path=/; Max-Age=${maxAge}; SameSite=Lax`;
}
