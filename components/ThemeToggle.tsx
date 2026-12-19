"use client";

import { useEffect, useSyncExternalStore } from "react";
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

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function setPref(pref: ThemePref) {
  if (pref === "system") localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, pref);
  apply(pref);
  listeners.forEach((l) => l());
}

const OPTIONS: { value: ThemePref; label: string; icon: string }[] = [
  { value: "system", label: "System", icon: "M2 3.5h12v8H2zM6 14h4M8 11.5V14" },
  { value: "light", label: "Light", icon: "M8 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1" },
  { value: "dark", label: "Dark", icon: "M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z" },
];

export function ThemeToggle() {
  const pref = useSyncExternalStore(subscribe, readPref, () => "system" as ThemePref);

  useEffect(() => {
    if (pref !== "system") return;
    const mq = matchMedia(DARK);
    const onChange = () => apply("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [pref]);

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
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d={o.icon} />
          </svg>
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}
