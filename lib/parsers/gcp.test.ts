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
