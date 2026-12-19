import type { Provider, ResourceDoc } from "../types";
import { getter, parseCsv } from "./common";

export type ParsedResource = Omit<ResourceDoc, "importId" | "importedAt">;

const DISK_FREE = new Set(["unattached", "available", "detached"]);
const DISK_IN_USE = new Set(["attached", "in-use", "in_use", "inuse", "reserved", "activesas"]);

// Maps each cloud's own wording (AWS "available"/"in-use", Azure "VM running"/"Unattached", GCP "RUNNING")
// onto the states the recommendation rules look for. A disk with no known state is judged by attached_to.
export function normalizeState(type: "vm" | "disk", raw: string, attachedTo: string | null): string {
  const state = raw.trim().toLowerCase();
  if (type === "disk") {
    if (DISK_FREE.has(state)) return "unattached";
    if (DISK_IN_USE.has(state)) return "attached";
    return attachedTo ? "attached" : "unattached";
  }
  if (/running/.test(state)) return "running";
  if (/stopp|deallocat|terminat|shut/.test(state)) return "stopped";
  return state;
}

// Billing exports carry no CPU or attachment data, so rightsizing needs this utilization snapshot.
export function parseInventory(text: string): { resources: ParsedResource[]; warnings: string[]; skipped: number } {
  const { rows, headers } = parseCsv(text);
  const get = getter(headers);
  const resources: ParsedResource[] = [];
  let skipped = 0;
  const optNum = (v: string) => (v === "" || Number.isNaN(Number(v)) ? null : Number(v));

  for (const row of rows) {
    const provider = get(row, "provider").toLowerCase() as Provider;
    const resourceId = get(row, "resource_id").toLowerCase();
    const type = get(row, "resource_type").toLowerCase();
    if (!["aws", "gcp", "azure"].includes(provider) || !resourceId || !["vm", "disk"].includes(type)) {
      skipped++;
      continue;
    }
    const attachedTo = get(row, "attached_to").toLowerCase() || null;
    resources.push({
      _id: `${provider}:${resourceId}`,
      provider,
      resourceId,
      name: get(row, "name") || resourceId.split("/").pop()!,
      resourceType: type as "vm" | "disk",
      size: get(row, "size"),
      vcpus: optNum(get(row, "vcpus")),
      memoryGb: optNum(get(row, "memory_gb")),
      state: normalizeState(type as "vm" | "disk", get(row, "state"), attachedTo),
      attachedTo,
      avgCpuPct: optNum(get(row, "avg_cpu_pct_14d", "avg_cpu_pct")),
      maxCpuPct: optNum(get(row, "max_cpu_pct_14d", "max_cpu_pct")),
      avgMemPct: optNum(get(row, "avg_mem_pct_14d", "avg_mem_pct")),
      region: get(row, "region"),
      team: (get(row, "team") || "untagged").toLowerCase(),
    });
  }
  return { resources, warnings: skipped ? [`${skipped} inventory rows were missing provider, resource_id or a vm/disk type.`] : [], skipped };
}
