// Deterministic billing exports in each provider's real column layout. Spike offsets are days before the last day:
// BigQuery runaway query (12), AWS egress (25-26), Lambda retry storm (40), Azure Log Analytics left on debug (1-2).
import { createHash } from "node:crypto";
import Papa from "papaparse";
import type { Provider } from "./types";

type Kind = "vm" | "disk" | "service";

interface Spec {
  provider: Provider;
  name: string;
  team: string | null; // null = untagged
  env: string;
  region: string;
  kind: Kind;
  daily: number;
  variable?: boolean;
  spikes?: [offset: number, factor: number][];
  service: string;
  serviceName?: string;
  sku: string;
  unit: string;
  unitPrice: number;
  account: string;
  group?: string;
  instanceType?: string;
  inv?: { size: string; vcpus?: number; memGb?: number; state: string; attachedTo?: string; avgCpu?: number; maxCpu?: number; avgMem?: number };
  gpu?: { sku: string; daily: number };
}

const AWS_ACCOUNTS: Record<string, string> = { prod: "111122223333", data: "444455556666" };
const AWS_PAYER = "999988887777";
const GCP_BILLING = "01A2B3-C4D5E6-F7G8H9";
const AZ_SUBS: Record<string, { id: string; name: string }> = {
  prod: { id: "8f2d5c1a-3b7e-4d9a-a1c6-2e4f6b8d0a13", name: "Production" },
  shared: { id: "c3a9e7b1-5d2f-4a8c-9e6b-7f1d3a5c9e20", name: "Shared Services" },
};

const hex = (seed: string, len: number) => createHash("md5").update(seed).digest("hex").slice(0, len);
const H = 24;

function ec2(name: string, team: string | null, type: string, hourly: number, cpu: [number, number], vcpus: number, memGb: number, account = "prod", extra: Partial<Spec> = {}): Spec {
  return {
    provider: "aws", name, team, env: "prod", region: "us-east-1", kind: "vm", daily: hourly * H, variable: false,
    service: "AmazonEC2", serviceName: "Amazon Elastic Compute Cloud", sku: `BoxUsage:${type}`, unit: "Hrs", unitPrice: hourly,
    account, instanceType: type, inv: { size: type, vcpus, memGb, state: "running", avgCpu: cpu[0], maxCpu: cpu[1], avgMem: 40 + cpu[0] / 2 }, ...extra,
  };
}
function ebs(name: string, team: string | null, gb: number, attachedTo: string | null, perGbMonth = 0.08, volType = "gp3"): Spec {
  return {
    provider: "aws", name, team, env: "prod", region: "us-east-1", kind: "disk", daily: (gb * perGbMonth) / 30.4,
    service: "AmazonEC2", serviceName: "Amazon Elastic Compute Cloud", sku: `EBS:VolumeUsage.${volType}`, unit: "GB-Mo", unitPrice: perGbMonth,
    account: "prod", inv: { size: `${volType} ${gb} GiB`, state: attachedTo ? "attached" : "unattached", attachedTo: attachedTo ?? undefined },
  };
}
function awsSvc(name: string, team: string | null, code: string, productName: string, sku: string, daily: number, unit: string, unitPrice: number, extra: Partial<Spec> = {}): Spec {
  return { provider: "aws", name, team, env: "prod", region: "us-east-1", kind: "service", daily, service: code, serviceName: productName, sku, unit, unitPrice, account: "prod", ...extra };
}

// GCP list prices, us-central1: [per vCPU-hour, per GB-hour, SKU prefix]
const GCP_RATES: Record<string, [number, number, string]> = {
  n2: [0.031611, 0.004237, "N2"],
  e2: [0.021811, 0.002923, "E2"],
  a2: [0.031611, 0.004237, "A2"],
};
function gce(name: string, team: string | null, project: string, machine: string, vcpus: number, memGb: number, cpu: [number, number], gpu?: Spec["gpu"]): Spec {
  const fam = machine.split("-")[0];
  const [core, ram] = GCP_RATES[fam];
  return {
    provider: "gcp", name, team, env: "prod", region: "us-central1", kind: "vm", daily: (vcpus * core + memGb * ram) * H,
    service: "Compute Engine", sku: fam, unit: "hour", unitPrice: 0, account: project, group: "us-central1-a", instanceType: machine,
    inv: { size: machine, vcpus, memGb, state: "running", avgCpu: cpu[0], maxCpu: cpu[1], avgMem: 35 + cpu[0] / 2 }, gpu,
  };
}
function pd(name: string, team: string | null, project: string, gb: number, attachedTo: string | null, ssd = false): Spec {
  const price = ssd ? 0.17 : 0.1;
  return {
    provider: "gcp", name, team, env: "prod", region: "us-central1", kind: "disk", daily: (gb * price) / 30.4,
    service: "Compute Engine", sku: ssd ? "SSD backed PD Capacity" : "Balanced PD Capacity", unit: "gibibyte month", unitPrice: price,
    account: project, group: "us-central1-a",
    inv: { size: `${ssd ? "pd-ssd" : "pd-balanced"} ${gb} GB`, state: attachedTo ? "attached" : "unattached", attachedTo: attachedTo ?? undefined },
  };
}
function gcpSvc(name: string, team: string | null, project: string, service: string, sku: string, daily: number, unit: string, unitPrice: number, extra: Partial<Spec> = {}): Spec {
  return { provider: "gcp", name, team, env: "prod", region: "us-central1", kind: "service", daily, service, sku, unit, unitPrice, account: project, ...extra };
}

function azVm(name: string, team: string | null, rg: string, series: string, size: string, hourly: number, cpu: [number, number], vcpus: number, memGb: number, sub = "prod"): Spec {
  return {
    provider: "azure", name, team, env: "prod", region: "eastus", kind: "vm", daily: hourly * H,
    service: "Virtual Machines", sku: `${series}|${size}`, unit: "1 Hour", unitPrice: hourly, account: sub, group: rg, instanceType: size.replace(/ /g, "_"),
    inv: { size: `Standard_${size.replace(/ /g, "_")}`, vcpus, memGb, state: "running", avgCpu: cpu[0], maxCpu: cpu[1], avgMem: 38 + cpu[0] / 2 },
  };
}
function azDisk(name: string, team: string | null, rg: string, tier: string, monthly: number, attachedTo: string | null): Spec {
  return {
    provider: "azure", name, team, env: "prod", region: "eastus", kind: "disk", daily: monthly / 30.4,
    service: "Storage", sku: `Premium SSD Managed Disks|${tier} LRS Disk`, unit: "1/Month", unitPrice: monthly, account: "prod", group: rg,
    inv: { size: `Premium_LRS ${tier}`, state: attachedTo ? "attached" : "unattached", attachedTo: attachedTo ?? undefined },
  };
}
function azSvc(name: string, team: string | null, rg: string, category: string, sku: string, daily: number, unit: string, unitPrice: number, extra: Partial<Spec> = {}): Spec {
  return { provider: "azure", name, team, env: "prod", region: "eastus", kind: "service", daily, service: category, sku, unit, unitPrice, account: "prod", group: rg, ...extra };
}

const SPECS: Spec[] = [
  ec2("api-prod-1", "payments", "m5.2xlarge", 0.384, [46, 88], 8, 32),
  ec2("api-prod-2", "payments", "m5.2xlarge", 0.384, [41, 85], 8, 32),
  ec2("web-frontend-1", "web", "c5.2xlarge", 0.34, [38, 79], 8, 16),
  ec2("ci-runner-legacy", "platform", "m5.4xlarge", 0.768, [1.2, 4.1], 16, 64),
  ec2("reporting-batch", "data-eng", "r5.2xlarge", 0.504, [7.5, 31], 8, 64, "data"),
  ec2("bastion", "platform", "t3.large", 0.0832, [6.2, 22], 2, 8),
  ec2("ml-training-gpu", "ml", "g4dn.xlarge", 0.526, [62, 99], 4, 16, "data"),
  ec2("kafka-broker-1", "platform", "m5.xlarge", 0.192, [35, 70], 4, 16),
  ...[1, 2, 3, 4, 5, 6].map((n) => ec2(`eks-node-${n}`, "platform", "m5.2xlarge", 0.384, [52 + n, 84 + n], 8, 32)),
  ebs("api-prod-1-root", "payments", 200, "api-prod-1"),
  ebs("api-prod-2-root", "payments", 200, "api-prod-2"),
  ebs("kafka-data", "platform", 1000, "kafka-broker-1"),
  ebs("reporting-scratch", "data-eng", 500, "reporting-batch"),
  ebs("old-migration-backup", "data-eng", 2000, null),
  ebs("restore-test-2025", "web", 750, null, 0.125, "io2"),
  awsSvc("payments-db", "payments", "AmazonRDS", "Amazon Relational Database Service", "Multi-AZUsage:db.r5.xlarge", 24.0, "Hrs", 1.0),
  awsSvc("analytics-db", "data-eng", "AmazonRDS", "Amazon Relational Database Service", "InstanceUsage:db.m5.large", 4.1, "Hrs", 0.171, { account: "data" }),
  awsSvc("acme-data-lake", "data-eng", "AmazonS3", "Amazon Simple Storage Service", "TimedStorage-ByteHrs", 40, "GB-Mo", 0.023 / 30.4, { account: "data" }),
  awsSvc("acme-web-assets", "web", "AmazonS3", "Amazon Simple Storage Service", "TimedStorage-ByteHrs", 6, "GB-Mo", 0.023 / 30.4),
  awsSvc("acme-logs", null, "AmazonS3", "Amazon Simple Storage Service", "TimedStorage-ByteHrs", 9, "GB-Mo", 0.023 / 30.4),
  awsSvc("cdn-egress", "web", "AWSDataTransfer", "AWS Data Transfer", "USE1-DataTransfer-Out-Bytes", 35, "GB", 0.09, { variable: true, spikes: [[26, 4], [25, 3.6]] }),
  awsSvc("payments-egress", "payments", "AWSDataTransfer", "AWS Data Transfer", "USE1-DataTransfer-Out-Bytes", 8, "GB", 0.09, { variable: true }),
  awsSvc("payments-webhooks", "payments", "AWSLambda", "AWS Lambda", "Lambda-GB-Second", 15, "Lambda-GB-Second", 0.0000166667, { variable: true, spikes: [[40, 3.5]] }),
  awsSvc("cloudwatch", "platform", "AmazonCloudWatch", "AmazonCloudWatch", "CW:MetricMonitorUsage", 14, "Metrics", 0.3 / 30.4),
  awsSvc("eks-prod", "platform", "AmazonEKS", "Amazon Elastic Kubernetes Service", "AmazonEKS-Hours:perCluster", 2.4, "Hrs", 0.1),
  awsSvc("nat-gateway", null, "AmazonEC2", "Amazon Elastic Compute Cloud", "NatGateway-Bytes", 10, "GB", 0.045, { variable: true }),
  awsSvc("warehouse", "data-eng", "AmazonRedshift", "Amazon Redshift", "Node:ra3.xlplus", 52.1, "Hrs", 1.086, { account: "data" }),

  gce("etl-worker-1", "data-eng", "acme-data-prod", "n2-standard-8", 8, 32, [55, 90]),
  gce("etl-worker-2", "data-eng", "acme-data-prod", "n2-standard-8", 8, 32, [52, 88]),
  gce("jupyter-hub", "ml", "acme-data-prod", "n2-highmem-16", 16, 128, [6.8, 28]),
  gce("web-render-1", "web", "acme-web-prod", "n2-standard-4", 4, 16, [44, 81]),
  gce("old-airflow-scheduler", "data-eng", "acme-data-prod", "e2-standard-8", 8, 32, [0.9, 3.0]),
  gce("ml-inference", "ml", "acme-data-prod", "a2-highgpu-1g", 12, 85, [71, 97], { sku: "Nvidia Tesla A100 GPU running in Americas", daily: 2.934 * H }),
  pd("etl-worker-1-data", "data-eng", "acme-data-prod", 500, "etl-worker-1"),
  pd("etl-worker-2-data", "data-eng", "acme-data-prod", 500, "etl-worker-2"),
  pd("jupyter-home", "ml", "acme-data-prod", 1000, "jupyter-hub", true),
  pd("pd-restore-test", "data-eng", "acme-data-prod", 2000, null, true),
  gcpSvc("bq-analysis", "data-eng", "acme-data-prod", "BigQuery", "Analysis", 60, "tebibyte", 6.25, { variable: true, spikes: [[12, 10]] }),
  gcpSvc("bq-storage", "data-eng", "acme-data-prod", "BigQuery", "Active Logical Storage", 8, "gibibyte month", 0.02),
  gcpSvc("gcs-data-lake", "data-eng", "acme-data-prod", "Cloud Storage", "Standard Storage US Multi-region", 30, "gibibyte month", 0.026),
  gcpSvc("gcs-web-assets", "web", "acme-web-prod", "Cloud Storage", "Standard Storage US Multi-region", 5, "gibibyte month", 0.026),
  gcpSvc("web-db", "web", "acme-web-prod", "Cloud SQL", "Cloud SQL for PostgreSQL: Regional - vCPU in Americas", 18, "hour", 0.0826),
  gcpSvc("gke-prod", "platform", "acme-platform", "Kubernetes Engine", "Regional Kubernetes Clusters", 2.4, "hour", 0.1),
  gcpSvc("web-api", "web", "acme-web-prod", "Cloud Run", "CPU Allocation Time (tier 1)", 9, "vCPU-second", 0.000024, { variable: true }),
  gcpSvc("web-egress", "web", "acme-web-prod", "Networking", "Network Internet Data Transfer Out from Americas to Americas", 22, "gibibyte", 0.12, { variable: true }),
  gcpSvc("logging", null, "acme-platform", "Cloud Logging", "Log Volume", 7, "gibibyte", 0.5),

  azVm("web-vm-01", "web", "rg-web-prod", "Dsv5 Series", "D4s v5", 0.192, [48, 86], 4, 16),
  azVm("web-vm-02", "web", "rg-web-prod", "Dsv5 Series", "D4s v5", 0.192, [45, 84], 4, 16),
  azVm("app-vm-01", "payments", "rg-payments-prod", "Dsv5 Series", "D8s v5", 0.384, [37, 78], 8, 32),
  azVm("build-agent-01", "platform", "rg-devops", "Dsv5 Series", "D16s v5", 0.768, [11, 38], 16, 64, "shared"),
  azVm("legacy-ftp-vm", "platform", "rg-legacy", "Dsv5 Series", "D4s v5", 0.192, [2.1, 6.5], 4, 16, "shared"),
  ...[1, 2, 3].map((n) => azVm(`aks-nodepool1-vmss00000${n}`, "platform", "mc_rg-aks_aks-prod_eastus", "Dsv5 Series", "D8s v5", 0.384, [58, 90], 8, 32)),
  azDisk("web-vm-01-osdisk", "web", "rg-web-prod", "P10", 19.71, "web-vm-01"),
  azDisk("web-vm-02-osdisk", "web", "rg-web-prod", "P10", 19.71, "web-vm-02"),
  azDisk("app-vm-01-data", "payments", "rg-payments-prod", "P30", 135.17, "app-vm-01"),
  azDisk("old-sql-data-disk", "data-eng", "rg-legacy", "P40", 259.05, null),
  azSvc("payments-sqldb", "payments", "rg-payments-prod", "SQL Database", "vCore|vCore", 30, "1 Hour", 0.505),
  azSvc("reporting-sqldb", "data-eng", "rg-data", "SQL Database", "vCore|vCore", 12, "1 Hour", 0.2525),
  azSvc("stacmeprod", "web", "rg-web-prod", "Storage", "Hot Block Blob|Hot LRS Data Stored", 20, "1 GB/Month", 0.0184),
  azSvc("egress", null, "rg-web-prod", "Bandwidth", "Rtn Preference: MGN|Standard Data Transfer Out", 12, "1 GB", 0.087, { variable: true }),
  azSvc("func-payments", "payments", "rg-payments-prod", "Functions", "Premium Plan|vCPU Duration", 5, "1 Hour", 0.173, { variable: true }),
  azSvc("law-platform", "platform", "rg-devops", "Log Analytics", "Analytics Logs|Pay-as-you-go Data Ingestion", 15, "1 GB", 2.3, { spikes: [[2, 7], [1, 6.5]], account: "shared" }),
  azSvc("aks-prod", "platform", "rg-aks", "Azure Kubernetes Service", "Standard|Standard Uptime SLA", 2.4, "1 Hour", 0.1),
];

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resourceId(s: Spec): string {
  if (s.provider === "aws") {
    const acct = AWS_ACCOUNTS[s.account];
    if (s.service === "AmazonEC2" && s.kind === "vm") return `i-0${hex(s.name, 16)}`;
    if (s.kind === "disk") return `vol-0${hex(s.name, 16)}`;
    if (s.service === "AmazonRDS") return `arn:aws:rds:us-east-1:${acct}:db:${s.name}`;
    if (s.service === "AmazonS3") return s.name;
    if (s.service === "AmazonEKS") return `arn:aws:eks:us-east-1:${acct}:cluster/${s.name}`;
    if (s.service === "AWSLambda") return `arn:aws:lambda:us-east-1:${acct}:function:${s.name}`;
    if (s.service === "AmazonRedshift") return `arn:aws:redshift:us-east-1:${acct}:cluster:${s.name}`;
    if (s.name === "nat-gateway") return `arn:aws:ec2:us-east-1:${acct}:natgateway/nat-0${hex(s.name, 16)}`;
    return "";
  }
  if (s.provider === "gcp") {
    if (s.kind === "vm") return `//compute.googleapis.com/projects/${s.account}/zones/${s.group}/instances/${s.name}`;
    if (s.kind === "disk") return `//compute.googleapis.com/projects/${s.account}/zones/${s.group}/disks/${s.name}`;
    if (s.service === "Cloud Storage") return `//storage.googleapis.com/projects/_/buckets/${s.name}`;
    if (s.service === "Cloud SQL") return `//cloudsql.googleapis.com/projects/${s.account}/instances/${s.name}`;
    if (s.service === "Cloud Run") return `//run.googleapis.com/projects/${s.account}/locations/us-central1/services/${s.name}`;
    return "";
  }
  const sub = AZ_SUBS[s.account].id;
  const provider =
    s.kind === "vm" ? "Microsoft.Compute/virtualMachines"
    : s.kind === "disk" ? "Microsoft.Compute/disks"
    : s.service === "SQL Database" ? "Microsoft.Sql/servers/sql-acme/databases"
    : s.service === "Storage" ? "Microsoft.Storage/storageAccounts"
    : s.service === "Functions" ? "Microsoft.Web/sites"
    : s.service === "Log Analytics" ? "Microsoft.OperationalInsights/workspaces"
    : s.service === "Azure Kubernetes Service" ? "Microsoft.ContainerService/managedClusters"
    : "Microsoft.Network/publicIPAddresses";
  return `/subscriptions/${sub}/resourceGroups/${s.group}/providers/${provider}/${s.name}`;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const mdy = (d: Date) => `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}/${d.getUTCFullYear()}`;
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

export interface SampleData {
  aws: string;
  gcp: string;
  azure: string;
  inventory: string;
  lastDay: Date;
}

export function generateSampleData(opts: { days?: number; lastDay?: Date } = {}): SampleData {
  const days = opts.days ?? 90;
  const now = new Date();
  const lastDay = opts.lastDay ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
  const rand = mulberry32(20261218);

  const aws: Record<string, string | number>[] = [];
  const gcp: Record<string, string | number>[] = [];
  const azure: Record<string, string | number>[] = [];

  for (let offset = days - 1; offset >= 0; offset--) {
    const day = new Date(lastDay.getTime() - offset * 86400000);
    const next = new Date(day.getTime() + 86400000);
    const dow = day.getUTCDay();
    const trend = 1 + 0.0015 * (days - offset);

    for (const s of SPECS) {
      let f = 1;
      if (s.variable) f *= (dow === 0 || dow === 6 ? 0.82 : 1.04) * (0.93 + rand() * 0.14) * trend;
      else if (s.kind === "service") f *= 0.98 + rand() * 0.04;
      for (const [o, factor] of s.spikes ?? []) if (o === offset) f *= factor;
      const cost = r6(s.daily * f);
      const team = s.team ?? "";
      const rid = resourceId(s);

      if (s.provider === "aws") {
        const usage = s.unit === "Hrs" ? (s.kind === "vm" || s.unitPrice === 0.1 ? 24 : r6(cost / s.unitPrice)) : r6(cost / s.unitPrice);
        aws.push({
          "identity/LineItemId": hex(`${s.name}${ymd(day)}`, 52),
          "identity/TimeInterval": `${ymd(day)}T00:00:00Z/${ymd(next)}T00:00:00Z`,
          "bill/PayerAccountId": AWS_PAYER,
          "lineItem/UsageAccountId": AWS_ACCOUNTS[s.account],
          "lineItem/LineItemType": "Usage",
          "lineItem/UsageStartDate": `${ymd(day)}T00:00:00Z`,
          "lineItem/UsageEndDate": `${ymd(next)}T00:00:00Z`,
          "lineItem/ProductCode": s.service,
          "lineItem/UsageType": s.sku.startsWith("EBS") || s.sku.startsWith("BoxUsage") || s.sku.startsWith("Nat") ? `USE1-${s.sku}` : s.sku,
          "lineItem/Operation": s.kind === "vm" ? "RunInstances" : s.kind === "disk" ? "CreateVolume-Gp3" : "",
          "lineItem/ResourceId": rid,
          "lineItem/UsageAmount": usage,
          "lineItem/UnblendedRate": r6(s.unitPrice),
          "lineItem/UnblendedCost": cost,
          "lineItem/CurrencyCode": "USD",
          "lineItem/LineItemDescription": s.kind === "vm" ? `$${s.unitPrice} per On Demand Linux ${s.instanceType} Instance Hour` : `${s.serviceName} usage`,
          "product/ProductName": s.serviceName ?? s.service,
          "product/region": s.region,
          "product/instanceType": s.instanceType ?? "",
          "pricing/unit": s.unit,
          "resourceTags/user:team": team,
          "resourceTags/user:env": s.env,
        });
      } else if (s.provider === "gcp") {
        const labels = JSON.stringify(team ? [{ key: "team", value: team }, { key: "env", value: s.env }] : [{ key: "env", value: s.env }]);
        const base = {
          billing_account_id: GCP_BILLING,
          "service.description": s.service,
          usage_start_time: `${ymd(day)} 00:00:00 UTC`,
          usage_end_time: `${ymd(next)} 00:00:00 UTC`,
          "project.id": s.account,
          "project.name": s.account,
          "location.region": s.region,
          "resource.name": s.kind === "service" ? s.name : s.name,
          "resource.global_name": rid,
          labels,
          currency: "USD",
        };
        if (s.kind === "vm") {
          const [core, ram, fam] = GCP_RATES[s.sku];
          const parts: [string, number, number, string][] = [
            [`${fam} Instance Core running in Americas`, s.inv!.vcpus! * core * H, s.inv!.vcpus! * H, "hour"],
            [`${fam} Instance Ram running in Americas`, s.inv!.memGb! * ram * H, s.inv!.memGb! * H, "gibibyte hour"],
          ];
          if (s.gpu) parts.push([s.gpu.sku, s.gpu.daily, 24, "hour"]);
          for (const [sku, c, amt, unit] of parts) {
            const lineCost = r6(c * f);
            const credit = s.sku === "a2" ? 0 : r6(-lineCost * 0.2); // sustained use discount; A2 is not eligible
            gcp.push({
              ...base, "sku.description": sku, cost: lineCost, "usage.amount": amt, "usage.unit": unit,
              credits: credit ? JSON.stringify([{ name: "Sustained Usage Discount", amount: credit, type: "SUSTAINED_USAGE_DISCOUNT" }]) : "[]",
            });
          }
        } else {
          gcp.push({ ...base, "sku.description": s.sku, cost, "usage.amount": r6(cost / s.unitPrice), "usage.unit": s.unit, credits: "[]" });
        }
      } else {
        const [sub, meter] = s.sku.split("|");
        const subInfo = AZ_SUBS[s.account];
        const tags = team ? `"team": "${team}","env": "${s.env}"` : `"env": "${s.env}"`;
        azure.push({
          BillingAccountId: "87654321",
          SubscriptionId: subInfo.id,
          SubscriptionName: subInfo.name,
          Date: mdy(day),
          ResourceGroup: s.group ?? "",
          ResourceId: rid,
          ResourceLocation: s.region,
          MeterCategory: s.service,
          MeterSubCategory: sub,
          MeterName: meter,
          ConsumedService: rid.split("/providers/")[1]?.split("/")[0] ?? "",
          Quantity: s.kind === "vm" ? 24 : s.kind === "disk" ? r6(1 / 30.4) : r6(cost / s.unitPrice),
          UnitOfMeasure: s.unit,
          EffectivePrice: r6(s.unitPrice),
          CostInBillingCurrency: cost,
          BillingCurrency: "USD",
          PricingModel: "OnDemand",
          Tags: tags,
        });
      }
    }
  }

  const inventory = SPECS.filter((s) => s.inv).map((s) => {
    const attachedSpec = s.inv!.attachedTo ? SPECS.find((x) => x.provider === s.provider && x.name === s.inv!.attachedTo) : undefined;
    return {
      provider: s.provider,
      resource_id: resourceId(s),
      name: s.name,
      resource_type: s.kind,
      size: s.inv!.size,
      vcpus: s.inv!.vcpus ?? "",
      memory_gb: s.inv!.memGb ?? "",
      state: s.inv!.state,
      attached_to: attachedSpec ? resourceId(attachedSpec) : "",
      avg_cpu_pct_14d: s.inv!.avgCpu ?? "",
      max_cpu_pct_14d: s.inv!.maxCpu ?? "",
      avg_mem_pct_14d: s.inv!.avgMem !== undefined ? Math.round(s.inv!.avgMem * 10) / 10 : "",
      region: s.region,
      team: s.team ?? "untagged",
    };
  });

  return {
    aws: Papa.unparse(aws),
    gcp: Papa.unparse(gcp),
    azure: Papa.unparse(azure),
    inventory: Papa.unparse(inventory),
    lastDay,
  };
}
