"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { timingSafeEqual } from "node:crypto";
import {
  AuthError,
  changeOwnPassword,
  checkPassword,
  createFirstAdmin,
  createUser,
  deleteUser,
  endSession,
  normalizeEmail,
  requireAdmin,
  requireUser,
  setPassword,
  setRole,
  signIn,
} from "@/lib/auth";
import { loadSampleData, clearAllData } from "@/lib/demo";
import { runAlertChecks, type AlertRunResult } from "@/lib/alerts";
import { createBudget, deleteBudget } from "@/lib/budgets";
import { PROVIDERS, type Provider } from "@/lib/types";
import { renderEmail, sendEmail } from "@/lib/email";
import { getSettings, parseEmails, reconvertUsd, saveSettings, type AppSettings } from "@/lib/settings";
import { RANGE_OPTIONS } from "@/lib/queries";

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export async function loadSampleAction() {
  await requireAdmin();
  await loadSampleData();
  refresh();
}

export async function clearDataAction() {
  await requireAdmin();
  await clearAllData();
  refresh();
}

export type RunAlertsState = { result?: AlertRunResult; error?: string } | null;

export async function runAlertsAction(): Promise<RunAlertsState> {
  try {
    await requireAdmin();
    const result = await runAlertChecks();
    refresh();
    return { result };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export type BudgetFormState = { error?: string; ok?: boolean } | null;

export async function createBudgetAction(_prev: BudgetFormState, form: FormData): Promise<BudgetFormState> {
  try {
    await requireAdmin();
  } catch (err) {
    return { error: message(err) };
  }
  const name = String(form.get("name") ?? "").trim();
  const scope = String(form.get("scope") ?? "total");
  const limit = Number(form.get("monthlyLimit"));
  const emails = parseEmails(String(form.get("emails") ?? ""));
  if (!name) return { error: "Give the budget a name." };
  if (!Number.isFinite(limit) || limit <= 0) return { error: "Monthly limit must be a positive number." };

  let scopeType: "total" | "provider" | "team" = "total";
  let scopeValue: string | null = null;
  if (scope.startsWith("provider:")) {
    scopeType = "provider";
    scopeValue = scope.slice(9);
    if (!PROVIDERS.includes(scopeValue as Provider)) return { error: "Unknown provider." };
  } else if (scope.startsWith("team:")) {
    scopeType = "team";
    scopeValue = scope.slice(5).trim().toLowerCase();
    if (!scopeValue) return { error: "Pick a team." };
  }
  await createBudget({ name, scopeType, scopeValue, monthlyLimit: limit, thresholds: [(await getSettings()).budgetWarnAt, 1], emails });
  refresh();
  return { ok: true };
}

export async function deleteBudgetAction(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  if (id) await deleteBudget(id);
  refresh();
}

export type TestEmailState = { ok?: string; error?: string } | null;

export async function sendTestEmailAction(_prev: TestEmailState, form: FormData): Promise<TestEmailState> {
  try {
    await requireAdmin();
  } catch (err) {
    return { error: message(err) };
  }
  const typed = parseEmails(String(form.get("to") ?? ""));
  const to = typed.length ? typed : (await getSettings()).recipients;
  if (!to.length) return { error: "Enter an address, or add default recipients above." };
  const { html, text } = renderEmail({
    heading: "Test alert from Cloud Costs",
    intro: "Email alerts are working. Spike and budget alerts will arrive like this.",
    items: [{ tone: "ok", title: "This is a test", detail: "No action needed." }],
  });
  const res = await sendEmail({ to, subject: "[Cloud cost alert] Test email", html, text });
  return res.status === "sent" ? { ok: `Sent to ${to.join(", ")}` } : { error: res.error ?? "Not sent." };
}

export type SettingsState = { ok?: string; error?: string; at?: number } | null;

const SETTING_KEYS = new Set<keyof AppSettings>([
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
]);

export async function saveSettingsAction(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  try {
    await requireAdmin();
  } catch (err) {
    return { error: message(err) };
  }
  const fields = String(form.get("_fields") ?? "")
    .split(",")
    .filter((k): k is keyof AppSettings => SETTING_KEYS.has(k as keyof AppSettings));
  if (!fields.length) return { error: "Nothing to save." };

  if (form.get("_intent") === "reset") {
    await saveSettings({}, fields);
    refresh();
    return { ok: "Back to defaults.", at: Date.now() };
  }

  const patch: Partial<AppSettings> = {};
  const num = (k: string, label: string, min: number, max: number, scale = 1) => {
    const raw = String(form.get(k) ?? "").trim();
    const n = Number(raw);
    if (!raw || !Number.isFinite(n) || n < min || n > max) throw new Error(`${label} must be between ${min} and ${max}.`);
    return n / scale;
  };

  try {
    for (const k of fields) {
      switch (k) {
        case "alertsEnabled":
        case "requireLogin":
          patch[k] = form.get(k) === "on";
          break;
        case "recipients": {
          const raw = String(form.get("recipients") ?? "");
          const tokens = raw.split(/[,;\s]+/).filter(Boolean);
          const valid = parseEmails(raw);
          if (valid.length !== tokens.length) throw new Error(`Not an email address: ${tokens.find((t) => !valid.includes(t))}`);
          patch.recipients = valid;
          break;
        }
        case "senderName": {
          const name = String(form.get("senderName") ?? "").replace(/[<>"\r\n]/g, "").trim();
          if (!name || name.length > 60) throw new Error("Sender name must be 1 to 60 characters.");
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
          const d = Number(form.get("defaultDays"));
          if (!(RANGE_OPTIONS as readonly number[]).includes(d)) throw new Error("Pick one of the listed periods.");
          patch.defaultDays = d;
          break;
        }
      }
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }

  if (patch.idleAvgCpu != null && patch.idleMaxCpu != null && patch.idleAvgCpu > patch.idleMaxCpu)
    return { error: "For idle VMs, the average CPU limit can't be above the peak limit." };
  if (patch.oversizedAvgCpu != null && patch.oversizedMaxCpu != null && patch.oversizedAvgCpu > patch.oversizedMaxCpu)
    return { error: "For oversized VMs, the average CPU limit can't be above the peak limit." };

  await saveSettings(patch);
  let ok = "Saved.";
  if (patch.usdInrRate != null && form.get("reconvert") === "on") {
    const n = await reconvertUsd(patch.usdInrRate);
    ok = `Saved. Re-converted ${n.toLocaleString("en-IN")} existing record${n === 1 ? "" : "s"} at ₹${patch.usdInrRate}.`;
  }
  refresh();
  return { ok, at: Date.now() };
}

export type FormState = { ok?: string; error?: string; at?: number } | null;

// Parse the way a browser would (it strips tabs and newlines, and treats `\` as `/`), then keep only same-origin paths.
const safeNext = (raw: unknown) => {
  const base = "http://same-origin.invalid";
  try {
    const url = new URL(String(raw ?? "/"), base);
    return url.origin === base ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
};

export async function signInAction(_prev: FormState, form: FormData): Promise<FormState> {
  const error = await signIn(form.get("email"), String(form.get("password") ?? ""));
  if (error) return { error };
  redirect(safeNext(form.get("next")));
}

export async function signOutAction() {
  await endSession();
  redirect("/");
}

function setupCodeMatches(given: string) {
  const expected = process.env.SETUP_CODE ?? "";
  if (!expected) return process.env.NODE_ENV !== "production";
  const a = Buffer.from(given.trim());
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function setupAdminAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (process.env.NODE_ENV === "production" && !process.env.SETUP_CODE) {
    return { error: "Set SETUP_CODE in the Vercel project first, then redeploy." };
  }
  if (!setupCodeMatches(String(form.get("code") ?? ""))) return { error: "That setup code is wrong." };
  const email = normalizeEmail(form.get("email"));
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  const password = String(form.get("password") ?? "");
  if (!email) return { error: "Enter a valid email address." };
  if (!name) return { error: "Enter your name." };
  const weak = checkPassword(password);
  if (weak) return { error: weak };
  try {
    await createFirstAdmin({ email, name, password });
  } catch (err) {
    return { error: message(err) };
  }
  redirect("/settings");
}

async function adminAction(fn: () => Promise<string>): Promise<FormState> {
  try {
    await requireAdmin();
    const ok = await fn();
    refresh();
    return { ok, at: Date.now() };
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message, at: Date.now() };
    throw err;
  }
}

export async function createUserAction(_prev: FormState, form: FormData): Promise<FormState> {
  return adminAction(async () => {
    const email = normalizeEmail(form.get("email"));
    const name = String(form.get("name") ?? "").trim().slice(0, 80);
    const role = form.get("role") === "admin" ? "admin" : "user";
    const password = String(form.get("password") ?? "");
    if (!email) throw new AuthError("Enter a valid email address.");
    if (!name) throw new AuthError("Enter a name.");
    const weak = checkPassword(password);
    if (weak) throw new AuthError(weak);
    await createUser({ email, name, role, password });
    return `Added ${name}. Share the password with them privately.`;
  });
}

export async function updateUserAction(_prev: FormState, form: FormData): Promise<FormState> {
  return adminAction(async () => {
    const email = normalizeEmail(form.get("email"));
    if (!email) throw new AuthError("No such account.");
    const intent = form.get("_intent");
    if (intent === "remove") {
      await deleteUser(email);
      return `Removed ${email}.`;
    }
    if (intent === "password") {
      const password = String(form.get("password") ?? "");
      const weak = checkPassword(password);
      if (weak) throw new AuthError(weak);
      await setPassword(email, password);
      return `New password set for ${email}. They've been signed out everywhere.`;
    }
    await setRole(email, form.get("role") === "admin" ? "admin" : "user");
    return `Updated ${email}.`;
  });
}

export async function changePasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
  try {
    const me = await requireUser();
    const next = String(form.get("next") ?? "");
    const weak = checkPassword(next);
    if (weak) return { error: weak };
    if (next !== String(form.get("confirm") ?? "")) return { error: "The new passwords don't match." };
    await changeOwnPassword(me.email, String(form.get("current") ?? ""), next);
    return { ok: "Password changed. Other devices have been signed out.", at: Date.now() };
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message };
    throw err;
  }
}
