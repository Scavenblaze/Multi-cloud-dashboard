import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { connection } from "next/server";
import { Navigation, NavShell, TopbarAccount, type NavCounts } from "@/components/Nav";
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
  return <Navigation counts={counts} user={user} canSignIn={canSignIn} />;
}

// The phone top bar's avatar or Sign in. getCurrentUser is cached per request, so this shares NavWithCounts' lookup.
async function AccountCorner() {
  await connection();
  if (!isDbConfigured()) return null;
  const user = await getCurrentUser().catch(() => undefined); // undefined: the database couldn't be reached
  return user === undefined ? null : <TopbarAccount user={user} canSignIn />;
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <NavShell
          account={
            <Suspense fallback={<span className="topbar-btn" aria-hidden />}>
              <AccountCorner />
            </Suspense>
          }
        >
          <Suspense fallback={<Navigation counts={null} user={null} canSignIn={false} />}>
            <NavWithCounts />
          </Suspense>
          <main className="main">{children}</main>
        </NavShell>
      </body>
    </html>
  );
}
