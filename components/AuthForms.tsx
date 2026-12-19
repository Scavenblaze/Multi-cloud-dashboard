"use client";

import { setupAdminAction, signInAction } from "@/app/actions";
import { useFormAction } from "./useFormAction";

export function SignInForm({ next }: { next?: string }) {
  const { state, pending, onSubmit } = useFormAction(signInAction, null);
  return (
    <form onSubmit={onSubmit} className="auth-form">
      <input type="hidden" name="next" value={next ?? "/"} />
      <label className="field">
        Email
        <input name="email" type="email" autoComplete="username" required autoFocus />
      </label>
      <label className="field">
        Password
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {state?.error ? <p className="error-text" role="alert">{state.error}</p> : null}
      <button className="btn btn-primary btn-block" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

export function SetupAdminForm({ needsCode }: { needsCode: boolean }) {
  const { state, pending, onSubmit } = useFormAction(setupAdminAction, null);
  return (
    <form onSubmit={onSubmit} className="auth-form">
      <label className="field">
        Your name
        <input name="name" autoComplete="name" required autoFocus />
      </label>
      <label className="field">
        Email
        <input name="email" type="email" autoComplete="username" required />
      </label>
      <label className="field">
        Password
        <input name="password" type="password" autoComplete="new-password" minLength={10} required />
        <span className="setting-hint">At least 10 characters.</span>
      </label>
      {needsCode ? (
        <label className="field">
          Setup code
          <input name="code" autoComplete="off" required />
          <span className="setting-hint">The SETUP_CODE value from the Vercel project. It only works until the first admin exists.</span>
        </label>
      ) : null}
      {state?.error ? <p className="error-text" role="alert">{state.error}</p> : null}
      <button className="btn btn-primary btn-block" disabled={pending}>{pending ? "Creating…" : "Create admin account"}</button>
    </form>
  );
}
