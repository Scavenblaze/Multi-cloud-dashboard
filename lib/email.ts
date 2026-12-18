export interface EmailResult {
  status: "sent" | "skipped" | "failed";
  error: string | null;
}

export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.ALERT_EMAIL_FROM);
}

export function defaultRecipients(): string[] {
  return (process.env.ALERT_EMAIL_TO ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim())
    .filter(Boolean);
}

export async function sendEmail(msg: { to: string[]; subject: string; html: string; text: string }): Promise<EmailResult> {
  if (!msg.to.length) return { status: "skipped", error: "No recipients configured (set ALERT_EMAIL_TO or budget emails)." };
  if (!emailConfigured()) {
    console.info(`[alerts] email not configured; would send "${msg.subject}" to ${msg.to.join(", ")}`);
    return { status: "skipped", error: "RESEND_API_KEY / ALERT_EMAIL_FROM not set." };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.ALERT_EMAIL_FROM, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text }),
    });
    if (!res.ok) return { status: "failed", error: `Resend ${res.status}: ${(await res.text()).slice(0, 300)}` };
    return { status: "sent", error: null };
  } catch (err) {
    return { status: "failed", error: err instanceof Error ? err.message : String(err) };
  }
}
