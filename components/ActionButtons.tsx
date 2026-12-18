"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { loadSampleAction, runAlertsAction, clearDataAction } from "@/app/actions";

export function SubmitButton({ children, pendingText, className = "btn" }: { children: React.ReactNode; pendingText: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending}>
      {pending ? pendingText : children}
    </button>
  );
}

export function LoadSampleButton({ primary = true }: { primary?: boolean }) {
  return (
    <form action={loadSampleAction}>
      <SubmitButton className={primary ? "btn btn-primary" : "btn"} pendingText="Generating 90 days of billing…">
        Load sample data
      </SubmitButton>
    </form>
  );
}

export function ClearDataButton() {
  return (
    <form
      action={clearDataAction}
      onSubmit={(e) => {
        if (!confirm("Delete all imported cost records, inventory, budgets and alert history?")) e.preventDefault();
      }}
    >
      <SubmitButton className="btn btn-danger" pendingText="Clearing…">
        Clear all data
      </SubmitButton>
    </form>
  );
}

export function RunAlertsButton() {
  const [state, action] = useActionState(runAlertsAction, null);
  return (
    <div className="stack" style={{ gap: 8, alignItems: "flex-end" }}>
      <form action={action}>
        <SubmitButton className="btn btn-primary" pendingText="Checking…">
          Run alert checks now
        </SubmitButton>
      </form>
      {state?.error ? <span className="small" style={{ color: "var(--critical)" }}>{state.error}</span> : null}
      {state?.result ? (
        <span className="small muted" role="status">
          {state.result.newAlerts === 0
            ? "No new alerts; everything has already been notified."
            : `${state.result.newAlerts} new alert${state.result.newAlerts === 1 ? "" : "s"}: ` +
              state.result.emails.map((e) => `${e.status}${e.to.length ? ` to ${e.to.join(", ")}` : ""}`).join("; ")}
        </span>
      ) : null}
    </div>
  );
}
