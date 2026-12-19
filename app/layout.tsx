import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { connection } from "next/server";
import { Nav, type NavCounts } from "@/components/Nav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { THEME_SCRIPT } from "@/lib/theme";
import { isDbConfigured } from "@/lib/mongodb";
import { getAttention } from "@/lib/attention";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { longDate } from "@/lib/format";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "Cloud Costs",
  description: "AWS, Google Cloud and Azure spend in one place: breakdowns, spike detection, budget alerts and savings.",
};

async function NavWithCounts() {
  await connection();
  let counts: NavCounts | null = null;
  let user: CurrentUser | null = null;
  let canSignIn = false;
  if (isDbConfigured()) {
    try {
      const [me, settings] = await Promise.all([getCurrentUser(), getSettings()]);
      user = me;
      canSignIn = true;
      const a = me || !settings.requireLogin ? await getAttention() : null;
      if (a) {
        counts = {
          spikes: a.spikes.length,
          budgets: a.budgets.length,
          recs: a.recs.length,
          dataThrough: longDate(a.dataThrough),
          emailOn: a.emailOn,
        };
      }
    } catch {}
  }
  return <Nav counts={counts} user={user} canSignIn={canSignIn} />;
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <div className="shell">
          <aside className="sidebar">
            <Link className="brand" href="/">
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
            <Suspense fallback={<Nav counts={null} user={null} canSignIn={false} />}>
              <NavWithCounts />
            </Suspense>
            <ThemeToggle />
          </aside>
          <main className="main">{children}</main>
        </div>
      </body>
    </html>
  );
}
