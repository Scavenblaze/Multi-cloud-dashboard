import { timingSafeEqual } from "node:crypto";
import { Router, type Request } from "express";
import { requireAdmin } from "../../lib/auth";
import { runAlertChecks } from "../../lib/alerts";
import { renderEmail, sendEmail } from "../../lib/email";
import { getSettings, parseEmails } from "../../lib/settings";
import { fields, HttpError, route, text } from "../http";

export const alertsRouter = Router();

/** Runs the spike and budget checks now and emails anything new (the button on Budgets and Settings). */
alertsRouter.post(
  "/alerts/run",
  route(async (_req, res) => {
    await requireAdmin();
    try {
      res.json({ result: await runAlertChecks() });
    } catch (err) {
      console.error("[alerts] manual run failed", err);
      throw new HttpError(500, err instanceof Error ? err.message : String(err));
    }
  }),
);

/** Sends a test email to the typed address, or to the default recipients. */
alertsRouter.post(
  "/email/test",
  route(async (req, res) => {
    await requireAdmin();
    const typed = parseEmails(text(fields(req), "to"));
    const to = typed.length ? typed : (await getSettings()).recipients;
    if (!to.length) throw new HttpError(400, "Enter an address, or add default recipients above.");
    const { html, text: plain } = renderEmail({
      heading: "Test alert from Cloud Costs",
      intro: "Email alerts are working. Spike and budget alerts will arrive like this.",
      items: [{ tone: "ok", title: "This is a test", detail: "No action needed." }],
    });
    const sent = await sendEmail({ to, subject: "[Cloud cost alert] Test email", html, text: plain });
    if (sent.status !== "sent") throw new HttpError(sent.status === "skipped" ? 503 : 502, sent.error ?? "Not sent.");
    res.json({ ok: `Sent to ${to.join(", ")}` });
  }),
);

function cronAuthorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return !process.env.VERCEL;
  const given = Buffer.from(req.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * The daily run, called by Vercel Schedules with `Authorization: Bearer $CRON_SECRET`. Deployments on Vercel refuse
 * to run it without a secret; locally it runs without one so it can be tried.
 */
alertsRouter.get(
  "/cron/daily",
  route(async (req, res) => {
    if (!cronAuthorized(req)) throw new HttpError(401, "Unauthorized");
    try {
      const result = await runAlertChecks({ daily: true });
      console.info("[cron] alert checks", JSON.stringify(result));
      res.json(result);
    } catch (err) {
      console.error("[cron] failed", err);
      throw new HttpError(500, "Alert checks failed. See the function logs.");
    }
  }),
);
