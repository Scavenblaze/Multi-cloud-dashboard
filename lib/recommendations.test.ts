import { beforeEach, describe, expect, it } from "vitest";
import { clearDb, setupTestDb } from "@/test/db.test";
import { dailySeries, insertCosts, insertResources } from "@/test/fixtures.test";
import { downsize, getRecommendations } from "./recommendations";
import { REC_LABEL } from "./labels";
import { saveSettings } from "./settings";

setupTestDb();

describe("downsize", () => {
  it("steps AWS sizes down one rung", () => {
    expect(downsize("aws", "m5.4xlarge")).toBe("m5.2xlarge");
    expect(downsize("aws", "c6i.large")).toBe("c6i.medium");
    expect(downsize("aws", "r5.12xlarge")).toBe("r5.8xlarge");
    expect(downsize("aws", "m5.24xlarge")).toBe("m5.12xlarge");
  });
  it("can't go below the smallest AWS size or handle unknown ones", () => {
    expect(downsize("aws", "t3.nano")).toBeNull();
    expect(downsize("aws", "weird")).toBeNull();
    expect(downsize("aws", "m5.metal")).toBeNull();
  });
  it("halves GCP machine types down to 2 vCPUs", () => {
    expect(downsize("gcp", "n2-standard-8")).toBe("n2-standard-4");
    expect(downsize("gcp", "n2-standard-2")).toBeNull();
    expect(downsize("gcp", "e2-micro")).toBeNull();
    // odd vCPU counts must still yield a whole-number size, never a fractional one
    expect(downsize("gcp", "c3-standard-5")).toBe("c3-standard-2");
  });
  it("halves Azure sizes down to 2 vCPUs, keeping the suffix", () => {
    expect(downsize("azure", "Standard_D8s_v5")).toBe("Standard_D4s_v5");
    expect(downsize("azure", "Standard_D2s_v5")).toBeNull();
    expect(downsize("azure", "Basic_A1")).toBeNull();
    // odd vCPU counts must still yield a whole-number size, never a fractional one
    expect(downsize("azure", "Standard_D5s_v5")).toBe("Standard_D2s_v5");
  });
});

describe("getRecommendations", () => {
  beforeEach(clearDb);

  it("finds nothing without an inventory", async () => {
    await insertCosts([{ date: "2026-11-01", cost: 10 }]);
    expect(await getRecommendations()).toEqual({ items: [], inventoryCount: 0 });
  });

  it("finds idle VMs, oversized VMs and unattached disks, with savings from the last 30 days of billing", async () => {
    await insertCosts([
      ...dailySeries("2026-10-23", 10, () => 1000, { resourceId: "i-idle" }),
      ...dailySeries("2026-10-23", 10, () => 2000, { resourceId: "i-big" }),
      ...dailySeries("2026-10-23", 10, () => 300, { resourceId: "vol-free" }),
      ...dailySeries("2026-10-23", 10, () => 500, { resourceId: "i-busy" }),
      { date: "2026-09-01", cost: 99_999, resourceId: "i-idle" },
    ]);
    await insertResources([
      { resourceId: "i-idle", resourceType: "vm", size: "m5.large", vcpus: 2, avgCpuPct: 2, maxCpuPct: 8 },
      { resourceId: "i-big", resourceType: "vm", size: "m5.4xlarge", vcpus: 16, avgCpuPct: 12, maxCpuPct: 40 },
      { resourceId: "vol-free", resourceType: "disk", state: "unattached" },
      { resourceId: "i-busy", resourceType: "vm", size: "m5.xlarge", vcpus: 4, avgCpuPct: 60, maxCpuPct: 95 },
    ]);
    const { items, inventoryCount } = await getRecommendations();
    expect(inventoryCount).toBe(4);
    expect(items.map((r) => [r.resourceId, r.type, r.billedDays, Math.round(r.monthlyCost), Math.round(r.monthlySavings)])).toEqual([
      ["i-idle", "idle-vm", 10, 30_400, 30_400],
      ["i-big", "oversized", 10, 60_800, 30_400],
      ["vol-free", "unattached-disk", 10, 9_120, 9_120],
    ]);
    const big = items.find((r) => r.type === "oversized")!;
    expect(big.targetSize).toBe("m5.2xlarge");
    expect(big.action).toBe("Downsize m5.4xlarge → m5.2xlarge");
    expect(items.find((r) => r.type === "idle-vm")?.action).toBe("Stop or terminate the idle VM");
    expect(items.find((r) => r.type === "unattached-disk")?.action).toMatch(/Snapshot/);
    expect(REC_LABEL.oversized).toBe("Oversized instance");
  });

  it("skips stopped VMs, VMs without CPU data, small VMs and attached disks", async () => {
    await insertCosts([{ date: "2026-11-01", cost: 100 }]);
    await insertResources([
      { resourceId: "i-stopped", resourceType: "vm", state: "stopped", vcpus: 8, avgCpuPct: 1, maxCpuPct: 2 },
      { resourceId: "i-nodata", resourceType: "vm", vcpus: 8 },
      { resourceId: "i-small", resourceType: "vm", size: "m5.large", vcpus: 2, avgCpuPct: 10, maxCpuPct: 30 },
      { resourceId: "vol-used", resourceType: "disk", state: "attached", attachedTo: "i-x" },
    ]);
    const { items, inventoryCount } = await getRecommendations();
    expect(inventoryCount).toBe(4);
    expect(items).toEqual([]);
  });

  it("shows zero savings for a resource with no billing, and keeps the generic action when it can't downsize", async () => {
    await insertCosts([{ date: "2026-11-01", cost: 100 }]);
    await insertResources([{ resourceId: "i-odd", resourceType: "vm", size: "custom-size", vcpus: 8, avgCpuPct: 10, maxCpuPct: 30 }]);
    const [r] = (await getRecommendations()).items;
    expect(r).toMatchObject({ type: "oversized", monthlyCost: 0, monthlySavings: 0, billedDays: 0, targetSize: null, action: "Downsize one instance size" });
  });

  it("uses the CPU limits saved in Settings", async () => {
    await insertCosts([{ date: "2026-11-01", cost: 100 }]);
    await insertResources([{ resourceId: "i-quiet", resourceType: "vm", size: "m5.large", vcpus: 2, avgCpuPct: 8, maxCpuPct: 20 }]);
    expect((await getRecommendations()).items).toEqual([]);
    await saveSettings({ idleAvgCpu: 10, idleMaxCpu: 25 });
    expect((await getRecommendations()).items.map((r) => r.type)).toEqual(["idle-vm"]);
    await saveSettings({}, ["idleAvgCpu", "idleMaxCpu"]);
  });

  it("uses the minimum vCPU count saved in Settings for oversized VMs", async () => {
    await insertCosts([{ date: "2026-11-01", cost: 100 }]);
    await insertResources([{ resourceId: "i-two", resourceType: "vm", size: "m5.large", vcpus: 2, avgCpuPct: 10, maxCpuPct: 30 }]);
    expect((await getRecommendations()).items).toEqual([]);
    await saveSettings({ oversizedMinVcpus: 2 });
    expect((await getRecommendations()).items.map((r) => r.type)).toEqual(["oversized"]);
    await saveSettings({}, ["oversizedMinVcpus"]);
  });
});
