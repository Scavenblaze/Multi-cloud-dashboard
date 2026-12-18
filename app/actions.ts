"use server";

import { refresh } from "next/cache";
import { loadSampleData, clearAllData } from "@/lib/demo";
import { runAlertChecks, type AlertRunResult } from "@/lib/alerts";
import { createBudget, deleteBudget, parseEmails } from "@/lib/budgets";
import { PROVIDERS, type Provider } from "@/lib/types";
import { defaultRecipients, renderEmail, sendEmail } from "@/lib/email";

export async function loadSampleAction() {
  await loadSampleData();
  refresh();
}

export async function clearDataAction() {
  await clearAllData();
  refresh();
}

export type RunAlertsState = { result?: AlertRunResult; error?: string } | null;

export async function runAlertsAction(): Promise<RunAlertsState> {
  try {
    const result = await runAlertChecks();
    refresh();
    return { result };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export type BudgetFormState = { error?: string; ok?: boolean } | null;

export async function createBudgetAction(_prev: BudgetFormState, form: FormData): Promise<BudgetFormState> {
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
  await createBudget({ name, scopeType, scopeValue, monthlyLimit: limit, thresholds: [0.8, 1], emails });
  refresh();
  return { ok: true };
}

export async function deleteBudgetAction(form: FormData) {
  const id = String(form.get("id") ?? "");
  if (id) await deleteBudget(id);
  refresh();
}

export type TestEmailState = { ok?: string; error?: string } | null;

export async function sendTestEmailAction(_prev: TestEmailState, form: FormData): Promise<TestEmailState> {
  const typed = parseEmails(String(form.get("to") ?? ""));
  const to = typed.length ? typed : defaultRecipients();
  if (!to.length) return { error: "Enter an address, or set ALERT_EMAIL_TO." };
  const { html, text } = renderEmail({
    heading: "Test alert from Cloud Costs",
    intro: "Email alerts are working. Spike and budget alerts will arrive like this.",
    items: [{ tone: "ok", title: "This is a test", detail: "No action needed." }],
  });
  const res = await sendEmail({ to, subject: "[Cloud cost alert] Test email", html, text });
  return res.status === "sent" ? { ok: `Sent to ${to.join(", ")}` } : { error: res.error ?? "Not sent." };
}
