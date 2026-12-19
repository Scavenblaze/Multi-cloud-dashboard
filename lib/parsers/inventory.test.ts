import { describe, expect, it } from "vitest";
import { parseInventory } from "./inventory";

const csv = (rows: string[][]) =>
  rows
    .map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(","))
    .join("\n");

const HEADERS = [
  "provider",
  "resource_id",
  "resource_type",
  "name",
  "size",
  "vcpus",
  "memory_gb",
  "state",
  "attached_to",
  "avg_cpu_pct_14d",
  "max_cpu_pct_14d",
  "avg_mem_pct_14d",
  "region",
  "team",
];

describe("parseInventory", () => {
  const text = csv([
    HEADERS,
    ["aws", "i-ABC", "vm", "", "m5.large", "2", "8", "running", "", "3.2", "10", "40", "us-east-1", "Data"],
    ["gcp", "projects/x/disks/d1", "disk", "", "", "", "", "available", "", "", "", "", "us-central1", ""],
    ["foo", "r1", "vm", "", "", "", "", "", "", "", "", "", "", ""],
    ["aws", "r2", "snapshot", "", "", "", "", "", "", "", "", "", "", ""],
  ]);
  const { resources, warnings, skipped } = parseInventory(text);

  it("keeps only vm/disk rows for known providers", () => {
    expect(resources).toHaveLength(2);
    expect(skipped).toBe(2);
    expect(warnings).toHaveLength(1);
  });
  it("builds a provider:resourceId id, lowercases and coerces numbers", () => {
    const vm = resources.find((r) => r.resourceType === "vm");
    expect(vm?._id).toBe("aws:i-abc");
    expect(vm?.resourceId).toBe("i-abc");
    expect(vm?.name).toBe("i-abc");
    expect(vm?.vcpus).toBe(2);
    expect(vm?.team).toBe("data");
  });
  it("derives a name from the last path segment and nulls missing numbers", () => {
    const disk = resources.find((r) => r.resourceType === "disk");
    expect(disk?._id).toBe("gcp:projects/x/disks/d1");
    expect(disk?.name).toBe("d1");
    expect(disk?.vcpus).toBeNull();
  });
});
