import { createHash } from "node:crypto";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { collections, isDbConfigured } from "@/lib/mongodb";
import { getLastAlertRun, getLastDailyUpdate } from "@/lib/alerts";
import { emailConfigured, senderAddress, SHARED_SENDER } from "@/lib/email";
import { getBounds, RANGE_OPTIONS } from "@/lib/queries";
import { defaultSettings, getSavedSettings, getSettings, type AppSettings } from "@/lib/settings";
import { longDate, money } from "@/lib/format";
import { Card, Notice, PageHead, PageSkeleton, Status } from "@/components/ui";
import { RunAlertsButton, TestEmailForm } from "@/components/ActionButtons";
import { SettingsForm } from "@/components/SettingsForm";
import { Field, NumberInput, Switch } from "@/components/SettingsFields";
import { AccountList, AddAccountForm, ChangePasswordForm } from "@/components/AccountForms";
import { ScrollToHash } from "@/components/ScrollToHash";
import { getCurrentUser, getOwnerEmail, listUsers } from "@/lib/auth";
import { authSecret } from "@/lib/session";

export default function SettingsPage() {
  return (
    <>
      <PageHead title="Settings" description="Who can see the dashboard, who gets alerts, how sensitive spike and savings checks are, and how costs are converted and shown." />
      <Suspense fallback={<PageSkeleton />}>
        <Settings />
      </Suspense>
    </>
  );
}

function Row({ ok, title, label, children }: { ok: boolean | "warn" | "off"; title: string; label?: string; children: React.ReactNode }) {
  return (
    <li className="check-row">
      <div>
        <div className="strong">{title}</div>
        <div className="small muted" style={{ marginTop: 2 }}>{children}</div>
      </div>
      <Status tone={ok === true ? "ok" : ok === "off" ? "info" : "warn"}>{label ?? (ok === true ? "Ready" : ok === "warn" ? "Partly set up" : ok === "off" ? "Off" : "Not set up")}</Status>
    </li>
  );
}

const pct = (n: number) => Math.round(n * 1000) / 10;

async function Settings() {
  await connection();
  const db = isDbConfigured();
  if (!db) {
    return (
      <Notice tone="warn" title="Connect a database to change settings">
        Settings are stored in MongoDB. Set MONGODB_URI in Vercel, then come back here.
      </Notice>
    );
  }
  const [bounds, records, lastRun, lastDaily, s, saved, me] = await Promise.all([
    getBounds(),
    collections().then((c) => c.costs.estimatedDocumentCount()),
    getLastAlertRun(),
    getLastDailyUpdate(),
    getSettings(),
    getSavedSettings(),
    getCurrentUser(),
  ]);
  const isAdmin = me?.role === "admin";
  const [accounts, owner] = isAdmin ? await Promise.all([listUsers(), getOwnerEmail()]) : [[], null];
  const viewerIsOwner = isAdmin && owner === me?.email;
  const readOnly = !isAdmin;
  const d = defaultSettings();
  const email = emailConfigured();
  const form = (fields: (keyof AppSettings)[]) => ({
    fields,
    version: createHash("sha256").update(JSON.stringify(fields.map((k) => s[k]))).digest("base64url").slice(0, 16),
    customized: fields.some((k) => k in saved),
    readOnly,
  });

  return (
    <div className="stack">
      {!isAdmin ? (
        <Notice
          tone="info"
          title={me ? "Only admins can change these settings" : "Sign in as an admin to change settings"}
          action={me ? undefined : <Link className="btn btn-sm" href="/login?next=/settings">Sign in</Link>}
        >
          {me ? "You can see how everything is set up and change your own password below." : "You can see how everything is set up, but changes need an admin account."}
        </Notice>
      ) : null}

      <Card title="Access" subtitle="Who can open the dashboard">
        <SettingsForm {...form(["requireLogin"])}>
          <Switch
            name="requireLogin"
            checked={s.requireLogin}
            label="Require sign-in to see the dashboard"
            description="When off, anyone with the link can look around, but only admins can change anything. When on, everyone needs an account."
          />
        </SettingsForm>
        <p className="hint">Admins can change settings, import or delete data, manage budgets, send alerts and look after user accounts. Only the owner, the account the app was set up with, can add, change or remove admins, and nobody can change the owner&rsquo;s account from here. Users can view everything and change their own password.</p>
      </Card>

      {isAdmin ? (
        <Card title="Accounts" subtitle={`${accounts.length} account${accounts.length === 1 ? "" : "s"}`}>
          <AccountList
            accounts={accounts.map((u) => ({
              email: u._id,
              name: u.name,
              role: u.role,
              lastLogin: u.lastLoginAt ? `last signed in ${longDate(u.lastLoginAt)}` : "never signed in",
              isYou: u._id === me?.email,
              isOwner: u._id === owner,
            }))}
            viewerIsOwner={viewerIsOwner}
          />
          <p className="section-label">Add someone</p>
          <AddAccountForm canAddAdmins={viewerIsOwner} />
        </Card>
      ) : null}

      {me ? (
        <Card id="your-account" title="Your account" subtitle={`${me.name} · ${me.email} · ${me.role === "admin" ? "Admin" : "User"}`}>
          <ChangePasswordForm />
          <ScrollToHash id="your-account" />
        </Card>
      ) : null}

      <Card title="Email alerts" subtitle="Every day you get one update email, with any new spike and budget alerts first" actions={isAdmin ? <RunAlertsButton /> : undefined}>
        {!email ? (
          <div style={{ marginBottom: 18 }}>
            <Notice tone="warn" title="Email isn't connected">
              Add RESEND_API_KEY to the Vercel project to send emails. You can still set recipients now.
            </Notice>
          </div>
        ) : null}
        <SettingsForm {...form(["alertsEnabled", "recipients", "senderName"])}>
          <Switch name="alertsEnabled" checked={s.alertsEnabled} label="Send alert emails" description="Turn off to pause emails. Alerts are still detected and listed on Budgets & alerts." />
          <div className="settings-grid">
            <Field label="Send alerts to" hint="Comma-separated. Budgets with their own emails use those instead.">
              <input
                name="recipients"
                defaultValue={isAdmin ? s.recipients.join(", ") : s.recipients.length ? `${s.recipients.length} address${s.recipients.length === 1 ? "" : "es"} (only admins can see them)` : ""}
                placeholder="you@company.com, finance@company.com"
              />
            </Field>
            <Field label="Sender name" hint={<>Emails come from <span className="mono">{s.senderName} &lt;{senderAddress()}&gt;</span></>}>
              <input name="senderName" defaultValue={s.senderName} maxLength={60} required />
            </Field>
          </div>
        </SettingsForm>
        {email && senderAddress() === SHARED_SENDER ? (
          <p className="hint">Resend&apos;s shared sender only delivers to your own Resend account address. To email anyone else, verify a domain in Resend and set ALERT_EMAIL_FROM.</p>
        ) : null}
        {email && isAdmin ? (
          <div className="settings-sub">
            <TestEmailForm placeholder={s.recipients[0] ?? "you@example.com"} />
          </div>
        ) : null}
      </Card>

      <div className="grid grid-2">
        <Card title="Spike detection" subtitle="When a day counts as a spike">
          <SettingsForm {...form(["spikeThreshold", "spikeMinDelta"])}>
            <div className="settings-grid">
              <Field label="Above the 7-day average by" hint={`Default ${pct(d.spikeThreshold)}%`}>
                <NumberInput name="spikeThreshold" value={pct(s.spikeThreshold)} min={5} max={1000} step="any" suffix="%" />
              </Field>
              <Field label="And at least" hint={`Default ${money(d.spikeMinDelta)}. Ignores small jumps.`}>
                <NumberInput name="spikeMinDelta" value={s.spikeMinDelta} min={0} max={10000000} step="any" prefix="₹" />
              </Field>
            </div>
          </SettingsForm>
        </Card>

        <Card title="Budgets" subtitle="When to warn before a budget runs out">
          <SettingsForm {...form(["budgetWarnAt"])}>
            <Field label="Early warning at" hint={`Default ${pct(d.budgetWarnAt)}%. You're also emailed at 100% and when the forecast goes over.`}>
              <NumberInput name="budgetWarnAt" value={pct(s.budgetWarnAt)} min={10} max={99} suffix="% of the limit" />
            </Field>
          </SettingsForm>
        </Card>
      </div>

      <Card title="Savings rules" subtitle="What counts as an idle or oversized machine, based on 14 days of CPU use">
        <SettingsForm {...form(["idleAvgCpu", "idleMaxCpu", "oversizedAvgCpu", "oversizedMaxCpu", "oversizedMinVcpus"])}>
          <div className="settings-grid settings-grid-rules">
            <div className="rule-group">
              <h3>Idle VM</h3>
              <Field label="Average CPU under" hint={`Default ${d.idleAvgCpu}%`}>
                <NumberInput name="idleAvgCpu" value={s.idleAvgCpu} min={0} max={100} step="any" suffix="%" />
              </Field>
              <Field label="Peak CPU under" hint={`Default ${d.idleMaxCpu}%`}>
                <NumberInput name="idleMaxCpu" value={s.idleMaxCpu} min={0} max={100} step="any" suffix="%" />
              </Field>
            </div>
            <div className="rule-group">
              <h3>Oversized VM</h3>
              <Field label="Average CPU under" hint={`Default ${d.oversizedAvgCpu}%`}>
                <NumberInput name="oversizedAvgCpu" value={s.oversizedAvgCpu} min={0} max={100} step="any" suffix="%" />
              </Field>
              <Field label="Peak CPU under" hint={`Default ${d.oversizedMaxCpu}%`}>
                <NumberInput name="oversizedMaxCpu" value={s.oversizedMaxCpu} min={0} max={100} step="any" suffix="%" />
              </Field>
              <Field label="With at least" hint={`Default ${d.oversizedMinVcpus}. Smaller machines can't be halved usefully.`}>
                <NumberInput name="oversizedMinVcpus" value={s.oversizedMinVcpus} min={1} max={512} suffix="vCPUs" />
              </Field>
            </div>
          </div>
        </SettingsForm>
        <p className="hint">Unattached disks are always flagged. Teams come from the <code>team</code> tag or label on each resource.</p>
      </Card>

      <div className="grid grid-2">
        <Card title="Currency" subtitle="Costs are stored and shown in Indian rupees">
          <SettingsForm {...form(["usdInrRate"])}>
            <Field label="1 US dollar equals" hint={`Default ₹${d.usdInrRate}. Used when importing USD billing exports.`}>
              <NumberInput name="usdInrRate" value={s.usdInrRate} min={1} max={1000} step="any" prefix="₹" />
            </Field>
            <label className="check">
              <input type="checkbox" name="reconvert" />
              Also re-convert data that&apos;s already imported
            </label>
          </SettingsForm>
        </Card>

        <Card title="Display" subtitle="How pages open">
          <SettingsForm {...form(["defaultDays"])}>
            <Field label="Default period" hint="Used on Overview and Explore costs when no period is picked.">
              <select name="defaultDays" defaultValue={String(s.defaultDays)}>
                {RANGE_OPTIONS.map((n) => (
                  <option key={n} value={n}>Last {n} days</option>
                ))}
              </select>
            </Field>
          </SettingsForm>
          <p className="hint">Light or dark mode is picked at the bottom of the sidebar and saved in this browser.</p>
        </Card>
      </div>

      <Card flush title="Connections" subtitle="Set in Vercel environment variables">
        <ul className="check-list">
          <Row ok={Boolean(bounds)} title="Billing data">
            {bounds ? <>{records.toLocaleString("en-IN")} daily cost records, {longDate(bounds.min)} to {longDate(bounds.max)}. <Link href="/import">Import more</Link></> : <>Database connected, but nothing imported yet. <Link href="/import">Import data</Link></>}
          </Row>
          <Row ok={email} title="Email (Resend)">
            {email ? `Connected. Sending from ${senderAddress()}.` : "Add RESEND_API_KEY to the Vercel project."}
          </Row>
          <Row ok={Boolean(process.env.CRON_SECRET)} title="Daily checks">
            Runs every day at 08:00 UTC and emails the daily update.{" "}
            {lastRun ? `Last run ${longDate(lastRun.at)} at ${lastRun.at.toISOString().slice(11, 16)} UTC: ${lastRun.result.newAlerts} new alert${lastRun.result.newAlerts === 1 ? "" : "s"}.` : "Hasn't run yet."}
            {lastDaily ? ` Last daily update emailed ${longDate(lastDaily)} at ${lastDaily.toISOString().slice(11, 16)} UTC.` : ""}
            {process.env.CRON_SECRET ? "" : " Set CRON_SECRET so only Vercel can trigger it."}
          </Row>
          <Row ok={Boolean(authSecret())} title="Accounts and sign-in">
            {authSecret() ? "AUTH_SECRET is set, so sign-in sessions are signed." : "Set AUTH_SECRET (a random string of 32+ characters) to enable sign-in."}
          </Row>
        </ul>
      </Card>
    </div>
  );
}
