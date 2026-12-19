import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { collections, isDbConfigured } from "@/lib/mongodb";
import { getLastAlertRun } from "@/lib/alerts";
import { defaultRecipients, emailConfigured, fromAddress, DEFAULT_FROM } from "@/lib/email";
import { getBounds } from "@/lib/queries";
import { SPIKE_MIN_DELTA, SPIKE_THRESHOLD } from "@/lib/anomalies";
import { RULES } from "@/lib/recommendations";
import { longDate, money, pct } from "@/lib/format";
import { Card, PageHead, PageSkeleton, Status } from "@/components/ui";
import { RunAlertsButton, TestEmailForm } from "@/components/ActionButtons";

export default function SettingsPage() {
  return (
    <>
      <PageHead title="Settings" description="What's connected, where alerts go, and the rules used to flag spikes and savings." />
      <Suspense fallback={<PageSkeleton />}>
        <Settings />
      </Suspense>
    </>
  );
}

function Row({ ok, title, label, children }: { ok: boolean | "warn" | "off"; title: string; label?: string; children: React.ReactNode }) {
  return (
    <li style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 12, padding: "13px 20px", borderTop: "1px solid var(--border)" }}>
      <div>
        <div className="strong">{title}</div>
        <div className="small muted" style={{ marginTop: 2 }}>{children}</div>
      </div>
      <Status tone={ok === true ? "ok" : ok === "off" ? "info" : "warn"}>{label ?? (ok === true ? "Ready" : ok === "warn" ? "Partly set up" : ok === "off" ? "Off" : "Not set up")}</Status>
    </li>
  );
}

async function Settings() {
  await connection();
  const db = isDbConfigured();
  const [bounds, records, lastRun] = db
    ? await Promise.all([getBounds(), collections().then((c) => c.costs.estimatedDocumentCount()), getLastAlertRun()])
    : [null, 0, null];
  const email = emailConfigured();
  const recipients = defaultRecipients();
  const usingSharedSender = fromAddress() === DEFAULT_FROM;
  const auth = Boolean(process.env.DASHBOARD_PASSWORD);

  return (
    <div className="stack">
      <Card flush title="Setup checklist">
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          <Row ok={db && Boolean(bounds)} title="Billing data">
            {!db ? "MONGODB_URI is not set." : bounds ? <>{records.toLocaleString()} daily cost records, {longDate(bounds.min)} to {longDate(bounds.max)}. <Link href="/import">Import more</Link></> : <>Database connected, but nothing imported yet. <Link href="/import">Import data</Link></>}
          </Row>
          <Row ok={email && recipients.length ? true : email ? "warn" : false} title="Email alerts">
            {!email ? "Add the Resend integration (or RESEND_API_KEY) to the Vercel project." : recipients.length ? `Sending through Resend to ${recipients.join(", ")}.` : "Resend is connected, but ALERT_EMAIL_TO is empty, so spike alerts have no recipient."}
          </Row>
          <Row ok={Boolean(process.env.CRON_SECRET)} title="Daily checks">
            Runs every day at 08:00 UTC.{" "}
            {lastRun ? `Last run ${longDate(lastRun.at)} at ${lastRun.at.toISOString().slice(11, 16)} UTC: ${lastRun.result.newAlerts} new alert${lastRun.result.newAlerts === 1 ? "" : "s"}.` : "Hasn't run yet."}
            {process.env.CRON_SECRET ? "" : " Set CRON_SECRET so only Vercel can trigger it."}
          </Row>
          <Row ok={auth || "off"} label={auth ? "On" : "Off"} title="Password protection">
            {auth ? "The dashboard asks for a password." : "Anyone with the link can see this dashboard. Set DASHBOARD_PASSWORD to require one."}
          </Row>
        </ul>
      </Card>

      <div className="grid grid-2">
        <Card title="Email alerts" subtitle="Who gets told about spikes and budget warnings" actions={<RunAlertsButton />}>
          <dl className="kv">
            <dt>Status</dt>
            <dd>{email ? <Status tone="ok">Connected to Resend</Status> : <Status tone="warn">Off</Status>}</dd>
            <dt>Sent from</dt>
            <dd>{fromAddress()}</dd>
            <dt>Default recipients</dt>
            <dd>{recipients.length ? recipients.join(", ") : <span className="faint">None (ALERT_EMAIL_TO)</span>}</dd>
            <dt>What triggers an email</dt>
            <dd>A spike in the latest 3 days of data, a budget passing 80% or 100%, or a forecast over budget</dd>
          </dl>
          {email && usingSharedSender ? (
            <p className="hint">Using Resend&apos;s shared sender, which only delivers to your own Resend account address. Verify a domain in Resend and set ALERT_EMAIL_FROM to email anyone.</p>
          ) : null}
          {email ? (
            <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--border)" }}>
              <TestEmailForm placeholder={recipients[0] ?? "you@example.com"} />
            </div>
          ) : null}
        </Card>

        <Card title="Detection rules" subtitle="Change these with environment variables in Vercel">
          <dl className="kv">
            <dt>Spike</dt>
            <dd>More than {pct(SPIKE_THRESHOLD)} above the previous 7-day average and at least {money(SPIKE_MIN_DELTA)} more <span className="faint">(SPIKE_THRESHOLD, SPIKE_MIN_DELTA)</span></dd>
            <dt>Idle VM</dt>
            <dd>Average CPU under {RULES.idleAvgCpu}% and peak under {RULES.idleMaxCpu}% over 14 days</dd>
            <dt>Oversized VM</dt>
            <dd>Average CPU under {RULES.oversizedAvgCpu}%, peak under {RULES.oversizedMaxCpu}%, {RULES.oversizedMinVcpus}+ vCPUs</dd>
            <dt>Unattached disk</dt>
            <dd>Billed but not attached to any machine</dd>
            <dt>Team</dt>
            <dd>Read from the <code>team</code> tag or label (TEAM_TAG_KEYS)</dd>
          </dl>
        </Card>
      </div>
    </div>
  );
}
