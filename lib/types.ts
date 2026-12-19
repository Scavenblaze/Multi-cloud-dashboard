export type Provider = "aws" | "gcp" | "azure";
export const PROVIDERS: Provider[] = ["aws", "gcp", "azure"];
export const PROVIDER_LABEL: Record<Provider, string> = {
  aws: "AWS",
  gcp: "Google Cloud",
  azure: "Azure",
};

export function prettyKey(key: string): string {
  const m = /^(aws|gcp|azure) · (.*)$/.exec(key);
  return m ? `${PROVIDER_LABEL[m[1] as Provider]} · ${m[2]}` : key;
}

export type Category =
  | "compute"
  | "storage"
  | "database"
  | "network"
  | "analytics"
  | "serverless"
  | "containers"
  | "monitoring"
  | "other";

export interface CostRecord {
  _id: string;
  provider: Provider;
  date: Date;
  accountId: string;
  accountName: string | null;
  service: string;
  serviceRaw: string;
  category: Category;
  sku: string;
  resourceId: string | null; // lowercased to join with the resources collection
  region: string;
  team: string;
  env: string | null;
  tags: Record<string, string>;
  usageAmount: number;
  usageUnit: string;
  listCost: number;
  cost: number; // net of credits
  currency: string;
  sourceCurrency?: string;
  fxRate?: number;
  importId: string;
  importedAt: Date;
}

export interface ResourceDoc {
  _id: string;
  provider: Provider;
  resourceId: string;
  name: string;
  resourceType: "vm" | "disk";
  size: string;
  vcpus: number | null;
  memoryGb: number | null;
  state: string;
  attachedTo: string | null;
  avgCpuPct: number | null;
  maxCpuPct: number | null;
  avgMemPct: number | null;
  region: string;
  team: string;
  importId: string;
  importedAt: Date;
}

export interface BudgetDoc {
  _id: string;
  name: string;
  scopeType: "total" | "provider" | "team";
  scopeValue: string | null;
  monthlyLimit: number;
  thresholds: number[];
  emails: string[];
  createdAt: Date;
}

export interface AlertDoc {
  _id: string;
  kind: "spike" | "budget" | "forecast";
  subject: string;
  detail: string;
  recipients: string[];
  status: "sent" | "skipped" | "failed";
  error: string | null;
  createdAt: Date;
}

export type Role = "admin" | "user";

export interface UserDoc {
  _id: string;
  name: string;
  role: Role;
  passwordHash: string;
  sessionVersion: number;
  failedLogins: number;
  lockedUntil: Date | null;
  createdAt: Date;
  lastLoginAt: Date | null;
  firstAdmin?: true;
}

export interface MetaDoc {
  _id: string;
  at: Date;
  value: unknown;
}

export interface ImportDoc {
  _id: string;
  kind: Provider | "inventory";
  filename: string;
  rows: number;
  inserted: number;
  updated: number;
  skipped: number;
  warnings: string[];
  minDate: Date | null;
  maxDate: Date | null;
  createdAt: Date;
}
