"use client";

import { useActionState, useEffect, useRef } from "react";
import { createBudgetAction } from "@/app/actions";
import { SubmitButton } from "./ActionButtons";

export function BudgetForm({ teams, warnAt }: { teams: string[]; warnAt: number }) {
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
          Applies to
          <select name="scope" defaultValue="total">
            <option value="total">All clouds</option>
            <optgroup label="One cloud">
              <option value="provider:aws">AWS</option>
              <option value="provider:gcp">Google Cloud</option>
              <option value="provider:azure">Azure</option>
            </optgroup>
            {teams.length ? (
              <optgroup label="One team">
                {teams.map((t) => (
                  <option key={t} value={`team:${t}`}>{t}</option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </label>
        <label className="field">
          Monthly limit (₹)
          <input name="monthlyLimit" type="number" min="1" step="1" required placeholder="500000" />
        </label>
        <label className="field">
          Alert emails
          <input name="emails" placeholder="Optional, comma-separated" />
        </label>
        <SubmitButton className="btn btn-primary" pendingText="Adding…">Add budget</SubmitButton>
      </div>
      {state?.error ? <p className="error-text">{state.error}</p> : null}
      <p className="hint">You&apos;ll get an email when spending passes {Math.round(warnAt * 100)}% and 100% of the limit, and once if the forecast says the month will end over it. Leave emails empty to use the default recipients from Settings.</p>
    </form>
  );
}
