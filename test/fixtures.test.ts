import { createUser, signIn } from "@/lib/auth";
import { collections } from "@/lib/mongodb";
import type { CostRecord, Provider, ResourceDoc, Role } from "@/lib/types";
import { cookieJar } from "./next-mocks.test";

export const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

let seq = 0;

export type CostInput = Partial<Omit<CostRecord, "date">> & { date: string | Date; cost: number };

export function costRecord(input: CostInput): CostRecord {
  const provider: Provider = input.provider ?? "aws";
  const { date, ...rest } = input;
  return {
    _id: `rec-${++seq}`,
    provider,
    accountId: "acct-1",
    accountName: null,
    service: "EC2",
    serviceRaw: "Amazon Elastic Compute Cloud",
    category: "compute",
    sku: "BoxUsage",
    resourceId: null,
    region: "us-east-1",
    team: "web",
    env: null,
    tags: {},
    usageAmount: 1,
    usageUnit: "Hrs",
    listCost: input.cost,
    currency: "INR",
    importId: "test-import",
    importedAt: new Date(),
    ...rest,
    date: typeof date === "string" ? day(date) : date,
  };
}

export async function insertCosts(inputs: CostInput[]) {
  const { costs } = await collections();
  const docs = inputs.map(costRecord);
  if (docs.length) await costs.insertMany(docs);
  return docs;
}

/** One record per day from `from` for `days` days, each costing `costFor(i)`. */
export function dailySeries(from: string, days: number, costFor: (i: number) => number, extra: Partial<CostRecord> = {}): CostInput[] {
  const start = day(from).getTime();
  return Array.from({ length: days }, (_, i) => ({ ...extra, date: new Date(start + i * 86_400_000), cost: costFor(i) }));
}

export type ResourceInput = Partial<ResourceDoc> & Pick<ResourceDoc, "resourceId" | "resourceType">;

export async function insertResources(inputs: ResourceInput[]) {
  const { resources } = await collections();
  const docs: ResourceDoc[] = inputs.map((r) => ({
    _id: `${r.provider ?? "aws"}:${r.resourceId}`,
    provider: "aws",
    name: r.resourceId,
    size: "",
    vcpus: null,
    memoryGb: null,
    state: r.resourceType === "vm" ? "running" : "attached",
    attachedTo: null,
    avgCpuPct: null,
    maxCpuPct: null,
    avgMemPct: null,
    region: "us-east-1",
    team: "web",
    importId: "test-import",
    importedAt: new Date(),
    ...r,
  }));
  if (docs.length) await resources.insertMany(docs);
  return docs;
}

export const TEST_PASSWORD = "test-password-123";

/** Creates an account with this role and leaves its session cookie in the jar. */
export async function signInAs(role: Role, email = `${role}-${++seq}@example.com`) {
  await createUser({ email, name: role === "admin" ? "Admin" : "Viewer", role, password: TEST_PASSWORD });
  cookieJar.clear();
  const error = await signIn(email, TEST_PASSWORD);
  if (error) throw new Error(error);
  return email;
}
