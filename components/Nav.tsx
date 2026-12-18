"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Overview", icon: "M2 13h12M4 10v3m4-7v7m4-10v10" },
  { href: "/explore", label: "Explore", icon: "M3 3h10v10H3zM3 7h10M7 3v10" },
  { href: "/anomalies", label: "Anomalies", icon: "M2 11l3-3 3 2 3-6 3 4" },
  { href: "/recommendations", label: "Recommendations", icon: "M8 2v2m0 8v2M3.8 3.8l1.4 1.4m5.6 5.6 1.4 1.4M2 8h2m8 0h2M8 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z" },
  { href: "/budgets", label: "Budgets & alerts", icon: "M3 4h10v8H3zM3 7h10M10.5 10h1" },
  { href: "/import", label: "Import data", icon: "M8 2v8m-3-3 3 3 3-3M3 12v2h10v-2" },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        return (
          <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d={l.icon} />
            </svg>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
