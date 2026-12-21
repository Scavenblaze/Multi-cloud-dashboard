// What the forms and buttons call. Each one sends a request to the Express API and then reloads the data on screen
// (router.revalidate re-runs the active route loaders), so lists, counts and badges update after every change.
import type { AlertRunResult } from "@/lib/alerts";
import { send, type Result } from "./api";
import { router } from "./router";

export type FormState = { ok?: string; error?: string; at?: number } | null;

const SERVER_ERROR = "Something went wrong. Try again.";

/** Turns an API answer into form state and refreshes the page data after a success. */
async function finish(r: Result & { status: number }): Promise<{ ok?: string; error?: string; at: number }> {
  const at = Date.now();
  if (r.error || r.status >= 400) return { error: r.error ?? SERVER_ERROR, at };
  await router.revalidate();
  return { ok: typeof r.ok === "string" ? r.ok : undefined, at };
}

/** For buttons without their own message area: a failure shows the page's error screen, as before. */
async function orThrow(r: Result & { status: number }) {
  if (r.error || r.status >= 400) throw new Error(r.error ?? SERVER_ERROR);
  await router.revalidate();
}

/** After signing in or out the whole app changes (navigation, permissions), so load the next page fresh. */
function go(r: Result & { status: number }): FormState {
  if (r.error || !r.redirect) return { error: r.error ?? SERVER_ERROR };
  window.location.assign(r.redirect);
  return null;
}

export const loadSampleAction = async () => orThrow(await send("POST", "/api/data/sample"));
export const clearDataAction = async () => orThrow(await send("DELETE", "/api/data"));

export type RunAlertsState = { result?: AlertRunResult; error?: string } | null;

export async function runAlertsAction(): Promise<RunAlertsState> {
  const r = await send("POST", "/api/alerts/run");
  if (r.error || r.status >= 400) return { error: r.error ?? SERVER_ERROR };
  await router.revalidate();
  return { result: r.result as AlertRunResult };
}

export type BudgetFormState = { error?: string; ok?: boolean } | null;

export async function createBudgetAction(_prev: BudgetFormState, form: FormData): Promise<BudgetFormState> {
  const r = await finish(await send("POST", "/api/budgets", form));
  return r.error ? { error: r.error } : { ok: true };
}

export async function deleteBudgetAction(form: FormData) {
  await orThrow(await send("DELETE", `/api/budgets/${encodeURIComponent(String(form.get("id") ?? ""))}`));
}

export type TestEmailState = { ok?: string; error?: string } | null;

export async function sendTestEmailAction(_prev: TestEmailState, form: FormData): Promise<TestEmailState> {
  const r = await send("POST", "/api/email/test", form);
  return r.error || r.status >= 400 ? { error: r.error ?? SERVER_ERROR } : { ok: String(r.ok) };
}

export const saveSettingsAction = async (_prev: FormState, form: FormData): Promise<FormState> => finish(await send("PUT", "/api/settings", form));

export const signInAction = async (_prev: FormState, form: FormData): Promise<FormState> => go(await send("POST", "/api/auth/login", form));
export const setupAdminAction = async (_prev: FormState, form: FormData): Promise<FormState> => go(await send("POST", "/api/auth/setup", form));

export async function signOutAction() {
  const r = await send("POST", "/api/auth/logout");
  if (r.error) throw new Error(r.error);
  go(r);
}

export const createUserAction = async (_prev: FormState, form: FormData): Promise<FormState> => finish(await send("POST", "/api/users", form));

/** One account row's buttons: Save role, Set password or Remove, told apart by the button's `_intent` value. */
export async function updateUserAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = `/api/users/${encodeURIComponent(String(form.get("email") ?? ""))}`;
  const intent = form.get("_intent");
  if (intent === "remove") return finish(await send("DELETE", user));
  if (intent === "password") return finish(await send("PUT", `${user}/password`, { password: String(form.get("password") ?? "") }));
  return finish(await send("PATCH", user, { role: String(form.get("role") ?? "user") }));
}

export const changePasswordAction = async (_prev: FormState, form: FormData): Promise<FormState> => finish(await send("POST", "/api/account/password", form));
