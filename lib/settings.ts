import { collections, isDbConfigured } from "./mongodb";
import { perRequest } from "./request-context";

export interface AppSettings {
  requireLogin: boolean;
  alertsEnabled: boolean;
  recipients: string[];
  senderName: string;
  spikeThreshold: number;
  spikeMinDelta: number;
  budgetWarnAt: number;
  idleAvgCpu: number;
  idleMaxCpu: number;
  oversizedAvgCpu: number;
  oversizedMaxCpu: number;
  oversizedMinVcpus: number;
  usdInrRate: number;
  defaultDays: number;
}

const env = (key: string, fallback: number) => {
  const n = Number(process.env[key]);
  return Number.isFinite(n) && process.env[key] !== "" && process.env[key] != null ? n : fallback;
};

/** Looks like an email address: one @, a dot in the domain, no spaces, at most 254 characters. Domain labels can't
 *  contain dots, so the pattern never backtracks: it runs on the public sign-in form, where a pattern like
 *  `[^@\s]+\.[^@\s]+` could be made to take seconds on one long crafted string. */
export const isEmail = (s: string) => s.length <= 254 && /^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/.test(s);

export function parseEmails(raw: string | null | undefined): string[] {
  return (raw ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim())
    .filter(isEmail);
}

export function defaultSettings(): AppSettings {
  return {
    requireLogin: false,
    alertsEnabled: true,
    recipients: parseEmails(process.env.ALERT_EMAIL_TO),
    senderName: "Cloud Costs",
    spikeThreshold: env("SPIKE_THRESHOLD", 0.4),
    spikeMinDelta: env("SPIKE_MIN_DELTA", 2000),
    budgetWarnAt: 0.8,
    idleAvgCpu: env("IDLE_AVG_CPU", 5),
    idleMaxCpu: env("IDLE_MAX_CPU", 15),
    oversizedAvgCpu: env("OVERSIZED_AVG_CPU", 20),
    oversizedMaxCpu: env("OVERSIZED_MAX_CPU", 50),
    oversizedMinVcpus: 4,
    usdInrRate: env("USD_INR_RATE", 88),
    defaultDays: 30,
  };
}

/** Effective settings: env-derived defaults overlaid with any DB-saved overrides. Read once per request. */
export const getSettings = perRequest(async (): Promise<AppSettings> => {
  const defaults = defaultSettings();
  if (!isDbConfigured()) return defaults;
  const { meta } = await collections();
  const doc = await meta.findOne({ _id: "settings" });
  return { ...defaults, ...((doc?.value as Partial<AppSettings> | undefined) ?? {}) };
});

export async function getSavedSettings(): Promise<Partial<AppSettings>> {
  const { meta } = await collections();
  const doc = await meta.findOne({ _id: "settings" });
  return (doc?.value as Partial<AppSettings> | undefined) ?? {};
}

export async function saveSettings(patch: Partial<AppSettings>, reset: (keyof AppSettings)[] = []) {
  const { meta } = await collections();
  const current = await getSavedSettings();
  const next: Partial<AppSettings> = { ...current, ...patch };
  for (const k of reset) delete next[k];
  await meta.replaceOne({ _id: "settings" }, { at: new Date(), value: next }, { upsert: true });
  return next;
}

/** Re-scale already-imported USD records to a new rupee rate in place; returns how many changed. */
export async function reconvertUsd(rate: number) {
  const { costs } = await collections();
  const scaled = (field: string) => ({ $round: [{ $multiply: [{ $divide: [field, "$fxRate"] }, rate] }, 4] });
  const res = await costs.updateMany({ sourceCurrency: "USD", fxRate: { $gt: 0, $ne: rate } }, [
    { $set: { cost: scaled("$cost"), listCost: scaled("$listCost"), fxRate: rate } },
  ]);
  return res.modifiedCount;
}
