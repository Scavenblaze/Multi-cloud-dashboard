export interface EmailResult {
  status: "sent" | "skipped" | "failed";
  error: string | null;
}

import { getSettings } from "./settings";

// Resend's shared sender works without a verified domain, but only delivers to the Resend account's own address.
export const SHARED_SENDER = "onboarding@resend.dev";

export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY);
}

export function senderAddress() {
  const raw = process.env.ALERT_EMAIL_FROM?.trim();
  if (!raw) return SHARED_SENDER;
  return raw.match(/<([^>]+)>/)?.[1].trim() ?? raw;
}

export function fromHeader(name: string) {
  const clean = name.replace(/[<>"\r\n]/g, "").trim();
  return clean ? `${clean} <${senderAddress()}>` : senderAddress();
}

export async function sendEmail(msg: { to: string[]; subject: string; html: string; text: string }): Promise<EmailResult> {
  if (!emailConfigured()) {
    // one line per entry: the subject can carry service names from an imported CSV
    const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ");
    console.info(`[alerts] email not configured; would send "${oneLine(msg.subject)}" to ${oneLine(msg.to.join(", ")) || "nobody"}`);
    return { status: "skipped", error: "Email is not set up (RESEND_API_KEY missing)." };
  }
  if (!msg.to.length) return { status: "skipped", error: "No recipients. Add them in Settings or on the budget." };
  const { senderName } = await getSettings();
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: fromHeader(senderName), to: msg.to, subject: msg.subject, html: msg.html, text: msg.text }),
    });
    if (!res.ok) return { status: "failed", error: `Resend ${res.status}: ${(await res.text()).slice(0, 300)}` };
    return { status: "sent", error: null };
  } catch (err) {
    return { status: "failed", error: err instanceof Error ? err.message : String(err) };
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Build the HTML + plain-text alert email. Every interpolated value is HTML-escaped (see `esc`). */
export function renderEmail(opts: { heading: string; intro: string; items: { title: string; detail: string; tone: "bad" | "warn" | "ok" | "info" }[] }) {
  const color = { bad: "#dc3c3d", warn: "#e09a00", ok: "#0aac23", info: "#1b64be" };
  const link = process.env.APP_URL ? `<p style="margin:20px 0 0"><a href="${esc(process.env.APP_URL)}" style="color:#1b64be">Open the dashboard</a></p>` : "";
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:600px;color:#1a1a19">
  <p style="margin:0 0 4px;font-size:12px;color:#8b8a85">Cloud Costs</p>
  <h2 style="margin:0 0 6px;font-size:20px">${esc(opts.heading)}</h2>
  <p style="margin:0 0 18px;color:#5f5e5a">${esc(opts.intro)}</p>
  ${opts.items
    .map(
      (i) => `<div style="border:1px solid #e6e5e1;border-left:4px solid ${color[i.tone]};border-radius:8px;padding:12px 14px;margin:0 0 10px">
    <div style="font-weight:600">${esc(i.title)}</div><div style="color:#5f5e5a;margin-top:4px;font-size:14px">${esc(i.detail)}</div></div>`,
    )
    .join("")}
  ${link}
</div>`;
  const text = [opts.heading, opts.intro, "", ...opts.items.map((i) => `• ${i.title}\n  ${i.detail}`), process.env.APP_URL ?? ""].join("\n");
  return { html, text };
}
