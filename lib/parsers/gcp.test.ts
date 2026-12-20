import { describe, expect, it } from "vitest";
import { parseGcp } from "./gcp";

const csv = (rows: string[][]) =>
  rows
    .map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(","))
    .join("\n");

const HEADERS = ["usage_start_time", "cost", "service_description", "sku_description", "credits", "project_id", "labels", "labels.env"];

describe("parseGcp", () => {
  const text = csv([
    HEADERS,
    ["2025-01-05", "100", "BigQuery", "Analysis", "-10", "proj-1", '{"team":"ml"}', "prod"],
    ["2025-01-05", "20", "Compute Engine", "Storage PD Capacity", "0", "proj-1", '{"team":"ml"}', ""],
    ["2025-01-05", "30", "Compute Engine", "Network Egress", "0", "proj-1", '{"team":"ml"}', ""],
    ["2025-01-05", "40", "Compute Engine", "N1 Predefined Instance Core", "0", "proj-1", '{"team":"ml"}', ""],
    ["2025-01-05", "50", "Cloud Storage", "Standard Storage", '[{"amount":-5}]', "proj-1", '{"team":"ml"}', ""],
  ]);
  const { records } = parseGcp(text);

  it("nets numeric credits into cost while keeping listCost gross", () => {
    const bq = records.find((r) => r.service === "BigQuery");
    expect(bq?.listCost).toBe(100);
    expect(bq?.cost).toBe(90);
    expect(bq?.category).toBe("analytics");
  });
  it("nets JSON-array credits into cost", () => {
    const cs = records.find((r) => r.service === "Cloud Storage");
    expect(cs?.cost).toBe(45);
  });
  it("splits Compute Engine into Persistent Disk and Networking by SKU", () => {
    expect(records.map((r) => r.service)).toEqual(
      expect.arrayContaining(["Persistent Disk", "Networking", "Compute Engine", "Cloud Storage"]),
    );
  });
  it("reads labels from the blob and from labels.* columns", () => {
    expect(records.every((r) => r.team === "ml")).toBe(true);
    const bq = records.find((r) => r.service === "BigQuery");
    expect(bq?.env).toBe("prod");
  });
});

describe("parseGcp edge cases", () => {
  const header = "usage_start_time,service.description,sku.description,cost,credits";
  it("skips rows without a date or cost and warns", () => {
    const r = parseGcp([header, ",Compute Engine,Core,5,", "2026-11-01T00:00:00Z,Compute Engine,Core,,"].join("\n"));
    expect(r.records).toHaveLength(0);
    expect(r.skipped).toBe(2);
    expect(r.warnings).toEqual(["2 GCP rows had no usage date or cost and were skipped."]);
  });
  it("treats unreadable credits as none, and plain-number credits as an amount", () => {
    const r = parseGcp([header, '2026-11-01T00:00:00Z,Compute Engine,Core,10,"[not json"', "2026-11-01T00:00:00Z,Compute Engine,Core,10,-4"].join("\n"));
    expect(r.records.map((x) => x.cost)).toEqual([10, 6]);
  });
});

describe("parseGcp with unusual input", () => {
  it("fills in defaults when optional columns are missing", () => {
    const { records } = parseGcp("usage_start_time,cost\n2026-11-01,4\n");
    expect(records).toEqual([
      expect.objectContaining({
        provider: "gcp",
        cost: 4,
        listCost: 4,
        service: "Other",
        accountId: "no-project",
        accountName: null,
        resourceId: null,
        region: "global",
        team: "untagged",
        tags: {},
      }),
    ]);
  });

  it("ignores credits it can't read", () => {
    const text = csv([
      ["usage_start_time", "cost", "credits"],
      ["2026-11-01", "10", "[not json"],
      ["2026-11-02", "10", ""],
    ]);
    expect(parseGcp(text).records.map((r) => r.cost)).toEqual([10, 10]);
  });
});
