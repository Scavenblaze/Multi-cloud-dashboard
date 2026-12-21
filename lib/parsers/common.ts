import { createHash } from "node:crypto";
import Papa from "papaparse";
import type { Category, CostRecord } from "../types";

export type ParsedRecord = Omit<CostRecord, "_id" | "importId" | "importedAt">;

export interface ParseResult {
  records: ParsedRecord[];
  warnings: string[];
  skipped: number;
}

export type Row = Record<string, string>;

export function parseCsv(text: string): { rows: Row[]; headers: string[] } {
  const out = Papa.parse<Row>(text.replace(/^\uFEFF/, ""), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim(),
  });
  return { rows: out.data, headers: out.meta.fields ?? [] };
}

export function getter(headers: string[]) {
  const byLower = new Map(headers.map((h) => [h.toLowerCase(), h]));
  return (row: Row, ...aliases: string[]): string => {
    for (const a of aliases) {
      const key = byLower.get(a.toLowerCase());
      if (key !== undefined && row[key] !== undefined && row[key] !== "") return String(row[key]).trim();
    }
    return "";
  };
}

export function num(v: string | undefined): number {
  if (!v) return 0;
  const n = Number(v.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export function utcDay(v: string): Date | null {
  if (!v) return null;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v);
  if (us) return new Date(Date.UTC(+us[3], +us[1] - 1, +us[2]));
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (iso && !/[T ]\d{2}:\d{2}.*([+-]\d{2}:?\d{2})$/.test(v)) return new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function sha1(...parts: (string | number | null | undefined)[]) {
  return createHash("sha1").update(parts.map((p) => String(p ?? "")).join("\u241f")).digest("hex");
}

const TEAM_KEYS = (process.env.TEAM_TAG_KEYS || "team,owner-team,owner_team,cost-center,costcenter")
  .split(",")
  .map((k) => k.trim().toLowerCase())
  .filter(Boolean);

export function teamFromTags(tags: Record<string, string>): string {
  const lower = Object.fromEntries(Object.entries(tags).map(([k, v]) => [k.toLowerCase(), v]));
  for (const k of TEAM_KEYS) if (lower[k]) return lower[k].trim().toLowerCase();
  return "untagged";
}

export function envFromTags(tags: Record<string, string>): string | null {
  const lower = Object.fromEntries(Object.entries(tags).map(([k, v]) => [k.toLowerCase(), v]));
  return (lower.env || lower.environment || lower.stage || null)?.toLowerCase() ?? null;
}

// Accepts JSON objects, GCP [{key,value}] arrays and Azure's brace-less `"k": "v","k2": "v2"`.
export function parseTagBlob(raw: string): Record<string, string> {
  if (!raw) return {};
  const s = raw.trim();
  const attempts = [s, s.startsWith("{") || s.startsWith("[") ? null : `{${s}}`].filter(Boolean) as string[];
  for (const a of attempts) {
    try {
      const v = JSON.parse(a);
      if (Array.isArray(v)) {
        return Object.fromEntries(
          v.filter((x) => x && typeof x.key === "string").map((x) => [x.key, String(x.value ?? "")]),
        );
      }
      if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)]));
    } catch {
      // not JSON after all: fall through to the key=value parser below
    }
  }
  return Object.fromEntries(
    s
      .split(/[;,]/)
      .map((p) => p.split(/[=:]/).map((x) => x.trim().replace(/^"|"$/g, "")))
      .filter((p) => p.length === 2 && p[0]),
  );
}

const CATEGORY_KEYWORDS: [RegExp, Category][] = [
  [/kubernetes|eks|gke|aks|container/i, "containers"],
  [/lambda|functions|cloud run|app engine|fargate/i, "serverless"],
  [/sql|rds|dynamo|cosmos|spanner|firestore|database|bigtable|redis|memorystore/i, "database"],
  [/bigquery|redshift|athena|synapse|dataflow|dataproc|emr|glue|kinesis|pub\/sub/i, "analytics"],
  [/transfer|bandwidth|egress|network|nat|vpc|cloudfront|cdn|load balanc|dns/i, "network"],
  [/disk|ebs|storage|s3|blob|backup|glacier|snapshot/i, "storage"],
  [/cloudwatch|monitor|logging|log analytics|insights/i, "monitoring"],
  [/ec2|compute|virtual machine|instance|vm/i, "compute"],
];

export function categorize(...labels: string[]): Category {
  const text = labels.join(" ");
  for (const [re, cat] of CATEGORY_KEYWORDS) if (re.test(text)) return cat;
  return "other";
}

// One record per resource-day; the deterministic _id makes re-importing a file replace rather than duplicate.
export function rollupDaily(records: ParsedRecord[]): (ParsedRecord & { _id: string })[] {
  const map = new Map<string, ParsedRecord & { _id: string }>();
  for (const r of records) {
    const id = sha1(r.provider, r.date.toISOString().slice(0, 10), r.accountId, r.service, r.sku, r.resourceId, r.team, r.region);
    const existing = map.get(id);
    if (existing) {
      existing.usageAmount += r.usageAmount;
      existing.listCost += r.listCost;
      existing.cost += r.cost;
    } else {
      map.set(id, { ...r, _id: id });
    }
  }
  for (const r of map.values()) {
    r.cost = Math.round(r.cost * 1e6) / 1e6;
    r.listCost = Math.round(r.listCost * 1e6) / 1e6;
  }
  return [...map.values()];
}
