// Names, labels and options shared by the API and the React client. Keep this file free of database and Node
// imports: the browser bundle imports it directly.
import { PROVIDER_LABEL, prettyKey, type Provider } from "./types";

/** The periods the filter bar offers, in days. */
export const RANGE_OPTIONS = [7, 30, 60, 90] as const;

export type SpikeScope = "total" | "provider" | "team" | "service";
export const SCOPE_LABEL: Record<SpikeScope, string> = {
  total: "All clouds",
  provider: "Provider",
  team: "Team",
  service: "Service",
};

export type RecType = "idle-vm" | "unattached-disk" | "oversized";
export const REC_LABEL: Record<RecType, string> = {
  "idle-vm": "Idle VM",
  "unattached-disk": "Unattached disk",
  oversized: "Oversized instance",
};

/** How a spike's subject reads in alerts and on the dashboard, e.g. "Team data" or "AWS · EC2". */
export function spikeName(s: { scope: SpikeScope; key: string }) {
  if (s.scope === "total") return "Total cloud spend";
  if (s.scope === "provider") return PROVIDER_LABEL[s.key as Provider] ?? s.key;
  if (s.scope === "team") return `Team ${s.key}`;
  return prettyKey(s.key);
}
