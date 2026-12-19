"use client";

import type { ReactNode } from "react";
import { saveSettingsAction } from "@/app/actions";
import { useFormAction } from "./useFormAction";

export function SettingsForm({ fields, version, customized, readOnly = false, children }: { fields: string[]; version: string; customized: boolean; readOnly?: boolean; children: ReactNode }) {
  const { state, pending, intent, onSubmit } = useFormAction(saveSettingsAction, null);
  const resetting = pending && intent === "reset";
  return (
    <form onSubmit={onSubmit} className="settings-form">
      <input type="hidden" name="_fields" value={fields.join(",")} />
      <fieldset key={version} className="settings-fields" disabled={readOnly}>
        {children}
      </fieldset>
      {readOnly ? null : (
        <div className="settings-actions">
          <button className="btn btn-primary" name="_intent" value="save" disabled={pending}>
            {pending && !resetting ? "Saving…" : "Save"}
          </button>
          {customized ? (
            <button className="btn" name="_intent" value="reset" formNoValidate disabled={pending}>
              {resetting ? "Resetting…" : "Reset to defaults"}
            </button>
          ) : null}
          {state?.error ? (
            <span className="error-text" role="alert" style={{ margin: 0 }}>{state.error}</span>
          ) : state?.ok ? (
            <span className="saved" role="status" key={state.at}>{state.ok}</span>
          ) : null}
        </div>
      )}
    </form>
  );
}
