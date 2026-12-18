"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { loadSampleAction, runAlertsAction, clearDataAction, sendTestEmailAction } from "@/app/actions";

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
      <SubmitButton className={primary ? "btn btn-primary" : "btn"} pendingText="Loading sample data…">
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
        if (!confirm("Delete all cost records, inventory, budgets and alert history? This can't be undone.")) e.preventDefault();
      }}
    >
      <SubmitButton className="btn btn-danger" pendingText="Deleting…">
        Delete all data
      </SubmitButton>
    </form>
  );
}

export function RunAlertsButton() {
  const [state, action] = useActionState(runAlertsAction, null);
  const r = state?.result;
  const sentTo = r?.emails.filter((e) => e.status === "sent").flatMap((e) => e.to) ?? [];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
      <form action={action}>
        <SubmitButton className="btn" pendingText="Checking…">
          Check for alerts now
        </SubmitButton>
      </form>
      {state?.error ? <span className="error-text" style={{ margin: 0 }}>{state.error}</span> : null}
      {r ? (
        <span className="small muted" role="status">
          {r.newAlerts === 0
            ? "Nothing new. Every current alert has already been sent."
            : sentTo.length
              ? `${r.newAlerts} new alert${r.newAlerts === 1 ? "" : "s"} emailed to ${[...new Set(sentTo)].join(", ")}`
              : `${r.newAlerts} new alert${r.newAlerts === 1 ? "" : "s"} logged below (not emailed)`}
        </span>
      ) : null}
    </div>
  );
}

export function TestEmailForm({ placeholder }: { placeholder: string }) {
  const [state, action] = useActionState(sendTestEmailAction, null);
  return (
    <form action={action}>
      <div className="actions" style={{ alignItems: "flex-end" }}>
        <label className="field" style={{ flex: "1 1 240px" }}>
          Send a test email to
          <input name="to" type="email" placeholder={placeholder} />
        </label>
        <SubmitButton className="btn btn-primary" pendingText="Sending…">Send test email</SubmitButton>
      </div>
      {state?.ok ? <p className="small" style={{ color: "var(--good-text)", marginTop: 8 }} role="status">{state.ok}</p> : null}
      {state?.error ? <p className="error-text" role="alert">{state.error}</p> : null}
    </form>
  );
}
