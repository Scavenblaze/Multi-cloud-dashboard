import type { Metadata } from "next";
import { Nav } from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Multi-cloud cost dashboard",
  description: "AWS, Google Cloud and Azure spend in one place: breakdowns, spike detection, budget alerts and savings.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside className="sidebar">
            <div className="brand">
              <span className="brand-mark" aria-hidden>
                <span style={{ height: 10, background: "var(--aws)" }} />
                <span style={{ height: 16, background: "var(--gcp)" }} />
                <span style={{ height: 12, background: "var(--azure)" }} />
              </span>
              Cloud Costs
            </div>
            <Nav />
            <div className="sidebar-foot">AWS · Google Cloud · Azure</div>
          </aside>
          <main className="main">{children}</main>
        </div>
      </body>
    </html>
  );
}
