"use client";

import { useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { saveSettingsAction } from "@/app/actions";

function Buttons({ canReset }: { canReset: boolean }) {
  const { pending, data } = useFormStatus();
  const resetting = pending && data?.get("_intent") === "reset";
  return (
    <>
      <button className="btn btn-primary" name="_intent" value="save" disabled={pending}>
        {pending && !resetting ? "Saving…" : "Save"}
      </button>
      {canReset ? (
        <button className="btn" name="_intent" value="reset" formNoValidate disabled={pending}>
          {resetting ? "Resetting…" : "Reset to defaults"}
        </button>
      ) : null}
    </>
  );
}

export function SettingsForm({ fields, version, customized, children }: { fields: string[]; version: string; customized: boolean; children: ReactNode }) {
  const [state, action] = useActionState(saveSettingsAction, null);
  return (
    <form action={action} className="settings-form">
      <input type="hidden" name="_fields" value={fields.join(",")} />
      <div key={version} className="settings-fields">
        {children}
      </div>
      <div className="settings-actions">
        <Buttons canReset={customized} />
        {state?.error ? (
          <span className="error-text" role="alert" style={{ margin: 0 }}>{state.error}</span>
        ) : state?.ok ? (
          <span className="saved" role="status" key={state.at}>{state.ok}</span>
        ) : null}
      </div>
    </form>
  );
}
