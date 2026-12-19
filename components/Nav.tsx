"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOutAction } from "@/app/actions";
import type { CurrentUser } from "@/lib/auth";

export interface NavCounts {
  spikes: number;
  budgets: number;
  recs: number;
  dataThrough: string;
  emailOn: boolean;
}

interface Item {
  href: string;
  label: string;
  icon: string;
  count?: (c: NavCounts) => { n: number; tone?: "bad" | "warn" } | null;
}

const GROUPS: { label: string; items: Item[] }[] = [
  {
    label: "Monitor",
    items: [
      { href: "/", label: "Overview", icon: "M2.5 13.5h11M4.5 10.5v3m3.5-7v7m3.5-10v10" },
      { href: "/explore", label: "Explore costs", icon: "M2.5 3.5h11v9h-11zM2.5 7h11M6.5 3.5v9" },
      {
        href: "/anomalies",
        label: "Spikes",
        icon: "M1.5 11.5l3-3 3 2 3.5-6.5 3.5 4.5",
        count: (c) => (c.spikes ? { n: c.spikes, tone: "bad" } : null),
      },
    ],
  },
  {
    label: "Save",
    items: [
      {
        href: "/recommendations",
        label: "Recommendations",
        icon: "M8 1.8v1.7m0 9v1.7M3.6 3.6l1.2 1.2m6.4 6.4 1.2 1.2M1.8 8h1.7m9 0h1.7M8 5.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6z",
        count: (c) => (c.recs ? { n: c.recs } : null),
      },
      {
        href: "/budgets",
        label: "Budgets & alerts",
        icon: "M2.5 4h11v8.5h-11zM2.5 7h11M10.5 10h1.5",
        count: (c) => (c.budgets ? { n: c.budgets, tone: "warn" } : null),
      },
    ],
  },
  {
    label: "Setup",
    items: [
      { href: "/import", label: "Import data", icon: "M8 2v8m-3-3 3 3 3-3M2.5 11.5v2h11v-2" },
      { href: "/settings", label: "Settings", icon: "M8 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8 1.5v1.8m0 9.4v1.8M3.4 3.4l1.3 1.3m6.6 6.6 1.3 1.3M1.5 8h1.8m9.4 0h1.8M3.4 12.6l1.3-1.3m6.6-6.6 1.3-1.3" },
    ],
  },
];

export function Nav({ counts, user, canSignIn }: { counts: NavCounts | null; user: CurrentUser | null; canSignIn: boolean }) {
  const path = usePathname();
  return (
    <>
      {GROUPS.map((g) => (
        <div className="nav-group" key={g.label}>
          <div className="nav-label">{g.label}</div>
          <nav className="nav" aria-label={g.label}>
            {g.items.map((item) => {
              const active = item.href === "/" ? path === "/" : path.startsWith(item.href);
              const count = counts && item.count ? item.count(counts) : null;
              return (
                <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
                  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d={item.icon} />
                  </svg>
                  {item.label}
                  {count ? <span className={`count${count.tone ? ` ${count.tone}` : ""}`}>{count.n}</span> : null}
                </Link>
              );
            })}
          </nav>
        </div>
      ))}
      <div className="sidebar-foot">
        {counts ? (
          <>
            <div className="row">
              <span className="faint">Data through</span>
              <span>{counts.dataThrough}</span>
            </div>
            <Link className="row" href="/settings" style={{ color: "inherit" }}>
              <span className="dot" style={{ background: counts.emailOn ? "var(--good)" : "var(--text-3)" }} />
              Email alerts {counts.emailOn ? "on" : "off"}
            </Link>
          </>
        ) : null}
      </div>
      {user ? (
        <div className="account">
          <span className="avatar" aria-hidden>{user.name.trim()[0]?.toUpperCase() ?? "?"}</span>
          <span className="account-text">
            <span className="account-name">{user.name}</span>
            <span className="account-role">{user.role === "admin" ? "Admin" : "User"}</span>
          </span>
          <form action={signOutAction}>
            <button className="account-out" type="submit">Sign out</button>
          </form>
        </div>
      ) : canSignIn && path !== "/login" ? (
        <Link className="account account-signin" href={`/login${path === "/" ? "" : `?next=${encodeURIComponent(path)}`}`}>
          Sign in
        </Link>
      ) : null}
    </>
  );
}
