"use client";

import { useSyncExternalStore } from "react";
import { THEME_KEY, type ThemePref } from "@/lib/theme";

const listeners = new Set<() => void>();
const DARK = "(prefers-color-scheme: dark)";

function readPref(): ThemePref {
  const p = localStorage.getItem(THEME_KEY);
  return p === "light" || p === "dark" ? p : "system";
}

function apply(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && matchMedia(DARK).matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

/** Notifies on every theme choice, and re-applies "system" when the device switches between light and dark. */
function subscribe(cb: () => void) {
  const mq = matchMedia(DARK);
  const onSystemChange = () => {
    if (readPref() !== "system") return;
    apply("system");
    cb();
  };
  listeners.add(cb);
  mq.addEventListener("change", onSystemChange);
  return () => {
    listeners.delete(cb);
    mq.removeEventListener("change", onSystemChange);
  };
}

const resolvedTheme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

function setPref(pref: ThemePref) {
  if (pref === "system") localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, pref);
  apply(pref);
  listeners.forEach((l) => l());
}

const SUN = "M8 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1";
const MOON = "M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z";
const OPTIONS: { value: ThemePref; label: string; icon: string }[] = [
  { value: "system", label: "System", icon: "M2 3.5h12v8H2zM6 14h4M8 11.5V14" },
  { value: "light", label: "Light", icon: SUN },
  { value: "dark", label: "Dark", icon: MOON },
];

const Glyph = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

/** One-tap light/dark switch for the phone top bar; the menu keeps the full System/Light/Dark choice. */
export function ThemeButton({ className }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, resolvedTheme, () => "light" as const);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" className={className} onClick={() => setPref(next)} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>
      <Glyph d={theme === "dark" ? SUN : MOON} />
    </button>
  );
}

export function ThemeToggle() {
  const pref = useSyncExternalStore(subscribe, readPref, () => "system" as ThemePref);

  return (
    <div className="theme-toggle" role="radiogroup" aria-label="Theme">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={pref === o.value}
          title={`${o.label} theme`}
          onClick={() => setPref(o.value)}
        >
          <Glyph d={o.icon} />
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}
