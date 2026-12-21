import { Router } from "express";
import { requireAdmin } from "../../lib/auth";
import { parseEmails, reconvertUsd, saveSettings, type AppSettings } from "../../lib/settings";
import { RANGE_OPTIONS } from "../../lib/labels";
import { fields, HttpError, route, text, type Fields } from "../http";

export const settingsRouter = Router();

const SETTING_KEYS: readonly (keyof AppSettings)[] = [
  "requireLogin",
  "alertsEnabled",
  "recipients",
  "senderName",
  "spikeThreshold",
  "spikeMinDelta",
  "budgetWarnAt",
  "idleAvgCpu",
  "idleMaxCpu",
  "oversizedAvgCpu",
  "oversizedMaxCpu",
  "oversizedMinVcpus",
  "usdInrRate",
  "defaultDays",
];

/** Validates the submitted values of `keys` into a settings patch. Percentages arrive as 0–100 and are stored as fractions. */
function parsePatch(f: Fields, keys: (keyof AppSettings)[]): Partial<AppSettings> {
  const patch: Partial<AppSettings> = {};
  const num = (k: string, label: string, min: number, max: number, scale = 1) => {
    const raw = text(f, k).trim();
    const n = Number(raw);
    if (!raw || !Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${label} must be between ${min} and ${max}.`);
    return n / scale;
  };
  for (const k of keys) {
    switch (k) {
      case "alertsEnabled":
      case "requireLogin":
        patch[k] = f.get(k) === "on";
        break;
      case "recipients": {
        const raw = text(f, "recipients");
        const tokens = raw.split(/[,;\s]+/).filter(Boolean);
        const valid = parseEmails(raw);
        if (valid.length !== tokens.length) throw new HttpError(400, `Not an email address: ${tokens.find((t) => !valid.includes(t))}`);
        patch.recipients = valid;
        break;
      }
      case "senderName": {
        const name = text(f, "senderName").replace(/[<>"\r\n]/g, "").trim();
        if (!name || name.length > 60) throw new HttpError(400, "Sender name must be 1 to 60 characters.");
        patch.senderName = name;
        break;
      }
      case "spikeThreshold":
        patch.spikeThreshold = num(k, "Spike threshold", 5, 1000, 100);
        break;
      case "spikeMinDelta":
        patch.spikeMinDelta = num(k, "Minimum increase", 0, 10_000_000);
        break;
      case "budgetWarnAt":
        patch.budgetWarnAt = num(k, "Early warning", 10, 99, 100);
        break;
      case "idleAvgCpu":
      case "idleMaxCpu":
      case "oversizedAvgCpu":
      case "oversizedMaxCpu":
        patch[k] = num(k, "CPU limits", 0, 100);
        break;
      case "oversizedMinVcpus":
        patch.oversizedMinVcpus = Math.round(num(k, "Minimum vCPUs", 1, 512));
        break;
      case "usdInrRate":
        patch.usdInrRate = num(k, "Exchange rate", 1, 1000);
        break;
      case "defaultDays": {
        const d = Number(f.get("defaultDays"));
        if (!(RANGE_OPTIONS as readonly number[]).includes(d)) throw new HttpError(400, "Pick one of the listed periods.");
        patch.defaultDays = d;
        break;
      }
    }
  }
  if (patch.idleAvgCpu != null && patch.idleMaxCpu != null && patch.idleAvgCpu > patch.idleMaxCpu)
    throw new HttpError(400, "For idle VMs, the average CPU limit can't be above the peak limit.");
  if (patch.oversizedAvgCpu != null && patch.oversizedMaxCpu != null && patch.oversizedAvgCpu > patch.oversizedMaxCpu)
    throw new HttpError(400, "For oversized VMs, the average CPU limit can't be above the peak limit.");
  return patch;
}

/**
 * Saves one Settings card. `_fields` lists the settings the card holds (unknown names are ignored), so a card
 * never touches another card's values; `_intent=reset` puts those settings back to their defaults instead.
 */
settingsRouter.put(
  "/",
  route(async (req, res) => {
    await requireAdmin();
    const f = fields(req);
    // The keys come from SETTING_KEYS, never from the request, so a name like __proto__ can't reach the patch.
    const requested = new Set(text(f, "_fields").split(","));
    const keys = SETTING_KEYS.filter((k) => requested.has(k));
    if (!keys.length) throw new HttpError(400, "Nothing to save.");

    if (f.get("_intent") === "reset") {
      await saveSettings({}, keys);
      res.json({ ok: "Back to defaults." });
      return;
    }

    const patch = parsePatch(f, keys);
    await saveSettings(patch);
    let ok = "Saved.";
    if (patch.usdInrRate != null && f.get("reconvert") === "on") {
      const n = await reconvertUsd(patch.usdInrRate);
      ok = `Saved. Re-converted ${n.toLocaleString("en-IN")} existing record${n === 1 ? "" : "s"} at ₹${patch.usdInrRate}.`;
    }
    res.json({ ok });
  }),
);
