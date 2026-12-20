"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { signOutAction } from "@/app/actions";
import type { CurrentUser } from "@/lib/auth";
import { ThemeButton, ThemeToggle } from "./ThemeToggle";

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

const ICONS = {
  menu: "M2.5 4.5h11M2.5 8h11M2.5 11.5h11",
  close: "M4 4l8 8M12 4l-8 8",
  account: "M8 8.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.5 14c.8-2.6 3-4 5.5-4s4.7 1.4 5.5 4",
  signOut: "M6.5 2.5h-3v11h3M10 5l3 3-3 3M13 8H6",
};

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

const initial = (u: CurrentUser) => u.name.trim()[0]?.toUpperCase() ?? "?";
const signInHref = (path: string) => `/login${path === "/" ? "" : `?next=${encodeURIComponent(path)}`}`;

function Brand({ onClick }: { onClick?: () => void }) {
  return (
    <Link className="brand" href="/" onClick={onClick}>
      <span className="brand-mark" aria-hidden>
        <span style={{ height: 10, background: "var(--aws)" }} />
        <span style={{ height: 18, background: "var(--gcp)" }} />
        <span style={{ height: 14, background: "var(--azure)" }} />
      </span>
      <span className="brand-text">
        Cloud Costs
        <span className="brand-sub">AWS · Google Cloud · Azure</span>
      </span>
    </Link>
  );
}

/** Closes a popup on Escape and, if `inside` is given, on a tap outside it. Runs only while `open`. */
function useDismiss(open: boolean, close: () => void, inside?: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => inside?.current && !inside.current.contains(e.target as Node) && close();
    document.addEventListener("keydown", onKey);
    if (inside) document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, close, inside]);
}

/** The avatar in the phone top bar and its menu: who you are, your account settings, and sign out.
 *  Open state is keyed to the page, so moving to another page closes it without an effect. */
function AccountMenu({ user, path }: { user: CurrentUser; path: string }) {
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path;
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpenAt(null), []);
  useDismiss(open, close, ref);
  return (
    <div className="menu" ref={ref}>
      <button
        type="button"
        className="topbar-btn"
        aria-expanded={open}
        aria-controls="account-menu"
        aria-label={`Account menu for ${user.name}`}
        onClick={() => setOpenAt(open ? null : path)}
      >
        <span className="avatar">{initial(user)}</span>
      </button>
      {open ? (
        <div className="menu-pop" id="account-menu">
          <div className="menu-head">
            <span className="avatar" aria-hidden>{initial(user)}</span>
            <span className="menu-who">
              <span className="menu-name">{user.name}</span>
              <span className="menu-email">{user.email}</span>
            </span>
            <span className="pill">{user.role === "admin" ? "Admin" : "User"}</span>
          </div>
          <Link className="menu-item" href="/settings#your-account" onClick={close}>
            <Icon d={ICONS.account} />
            Your account
          </Link>
          <form action={signOutAction}>
            <button className="menu-item menu-danger" type="submit">
              <Icon d={ICONS.signOut} />
              Sign out
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

const DrawerContext = createContext<{ open: boolean; close: () => void }>({ open: false, close: () => {} });

/** The page frame. Owns the phone top bar (menu button, brand, light/dark switch, and `account`) and the drawer's
 *  open state, outside the layout's Suspense boundaries, so the menu and theme buttons work as soon as the page's
 *  JavaScript runs instead of after the navigation data has streamed in. The drawer itself is the sidebar, slid in
 *  by CSS from `data-drawer-open`, so it opens even while the sidebar is still the placeholder. */
export function NavShell({ account, children }: { account: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname();
  // open state is the page it was opened on, so moving to another page closes it without an effect
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path;
  const close = useCallback(() => setOpenAt(null), []);
  const menuButton = useRef<HTMLButtonElement>(null);
  const openedOn = useRef<string | null>(null);
  const ctx = useMemo(() => ({ open, close }), [open, close]);
  useDismiss(open, close);

  useEffect(() => {
    if (!open) {
      // give focus back to the menu button, unless the drawer closed because you went to another page
      if (openedOn.current === path) menuButton.current?.focus();
      openedOn.current = null;
      return;
    }
    openedOn.current = path;
    document.querySelector<HTMLElement>("#sidebar .drawer-close")?.focus();
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden"; // the page behind stays put while the drawer is open
    const wide = matchMedia("(min-width: 901px)");
    wide.addEventListener("change", close); // rotating or resizing into the desktop layout closes it
    return () => {
      root.style.overflow = overflow;
      wide.removeEventListener("change", close);
    };
  }, [open, path, close]);

  return (
    <DrawerContext.Provider value={ctx}>
      <div className="shell" data-drawer-open={open || undefined}>
        <header className="topbar">
          <button ref={menuButton} type="button" className="topbar-btn" aria-label="Open menu" aria-expanded={open} aria-controls="sidebar" onClick={() => setOpenAt(path)}>
            <Icon d={ICONS.menu} />
          </button>
          <Brand />
          <div className="topbar-end">
            <ThemeButton className="topbar-btn" />
            {account}
          </div>
        </header>
        {children}
        <div className="backdrop" onClick={close} aria-hidden />
      </div>
    </DrawerContext.Provider>
  );
}

/** The top bar's account corner: the avatar menu when signed in, Sign in when not (except on the sign-in page). */
export function TopbarAccount({ user, canSignIn }: { user: CurrentUser | null; canSignIn: boolean }) {
  const path = usePathname();
  if (user) return <AccountMenu user={user} path={path} />;
  return canSignIn && path !== "/login" ? <Link className="topbar-signin" href={signInHref(path)}>Sign in</Link> : null;
}

/** The sidebar: page links with counts, data status, the account card and the theme picker. A fixed column on
 *  wide screens; the drawer on phones (900px and narrower). */
export function Navigation({ counts, user, canSignIn }: { counts: NavCounts | null; user: CurrentUser | null; canSignIn: boolean }) {
  const path = usePathname();
  const { open, close } = useContext(DrawerContext);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // the real sidebar can replace the placeholder while the drawer is open; keep focus inside it
    if (open && !closeButton.current?.contains(document.activeElement)) closeButton.current?.focus();
  }, [open]);
  return (
    <>
      <aside className="sidebar" id="sidebar">
        <div className="sidebar-head">
          <Brand onClick={close} />
          <button ref={closeButton} type="button" className="drawer-close" aria-label="Close menu" onClick={close}>
            <Icon d={ICONS.close} />
          </button>
        </div>
        {GROUPS.map((g) => (
          <div className="nav-group" key={g.label}>
            <div className="nav-label">{g.label}</div>
            <nav className="nav" aria-label={g.label}>
              {g.items.map((item) => {
                const active = item.href === "/" ? path === "/" : path.startsWith(item.href);
                const count = counts && item.count ? item.count(counts) : null;
                return (
                  <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} onClick={close}>
                    <Icon d={item.icon} />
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
              <Link className="row" href="/settings" style={{ color: "inherit" }} onClick={close}>
                <span className="dot" style={{ background: counts.emailOn ? "var(--good)" : "var(--text-3)" }} />
                Email alerts {counts.emailOn ? "on" : "off"}
              </Link>
            </>
          ) : null}
        </div>
        {user ? (
          <div className="account">
            <span className="avatar" aria-hidden>{initial(user)}</span>
            <span className="account-text">
              <span className="account-name">{user.name}</span>
              <span className="account-role">{user.role === "admin" ? "Admin" : "User"}</span>
            </span>
            <form action={signOutAction}>
              <button className="account-out" type="submit">Sign out</button>
            </form>
          </div>
        ) : canSignIn && path !== "/login" ? (
          <Link className="account account-signin" href={signInHref(path)} onClick={close}>
            Sign in
          </Link>
        ) : null}
        <ThemeToggle />
      </aside>
    </>
  );
}
