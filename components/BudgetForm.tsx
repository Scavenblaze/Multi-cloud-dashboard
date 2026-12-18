"use client";

import { useActionState, useEffect, useRef } from "react";
import { createBudgetAction } from "@/app/actions";
import { SubmitButton } from "./ActionButtons";

export function BudgetForm({ teams }: { teams: string[] }) {
  const [state, action] = useActionState(createBudgetAction, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return (
    <form action={action} ref={ref}>
      <div className="form-row">
        <label className="field">
          Name
          <input name="name" required placeholder="e.g. Web team" />
        </label>
        <label className="field">
          Scope
          <select name="scope" defaultValue="total">
            <option value="total">All clouds</option>
            <option value="provider:aws">AWS</option>
            <option value="provider:gcp">Google Cloud</option>
            <option value="provider:azure">Azure</option>
            {teams.map((t) => (
              <option key={t} value={`team:${t}`}>Team: {t}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Monthly limit (USD)
          <input name="monthlyLimit" type="number" min="1" step="1" required placeholder="5000" />
        </label>
        <label className="field">
          Alert emails
          <input name="emails" placeholder="finops@example.com" />
        </label>
        <SubmitButton className="btn btn-primary" pendingText="Saving…">Add budget</SubmitButton>
      </div>
      {state?.error ? <p className="small" style={{ color: "var(--critical)" }}>{state.error}</p> : null}
      <p className="small muted" style={{ marginBottom: 0 }}>
        Alerts fire at 80% and 100% of the limit, and once a month if the run-rate forecast exceeds it. With no emails here,
        ALERT_EMAIL_TO is used.
      </p>
    </form>
  );
}
