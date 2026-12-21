import type { ReactNode } from "react";

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field setting">
      <span className="setting-label">{label}</span>
      {children}
      {hint ? <span className="setting-hint">{hint}</span> : null}
    </label>
  );
}

export function NumberInput({
  name,
  value,
  min,
  max,
  step = 1,
  prefix,
  suffix,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  step?: number | "any";
  prefix?: string;
  suffix?: string;
}) {
  return (
    <span className="affix">
      {prefix ? <span className="affix-text">{prefix}</span> : null}
      <input name={name} type="number" inputMode="decimal" defaultValue={value} min={min} max={max} step={step} required />
      {suffix ? <span className="affix-text">{suffix}</span> : null}
    </span>
  );
}

export function Switch({ name, checked, label, description }: { name: string; checked: boolean; label: string; description?: string }) {
  return (
    <label className="switch-row">
      <span>
        <span className="setting-label">{label}</span>
        {description ? <span className="setting-hint">{description}</span> : null}
      </span>
      <span className="switch">
        <input type="checkbox" role="switch" name={name} defaultChecked={checked} />
        <span className="switch-track" aria-hidden />
      </span>
    </label>
  );
}
