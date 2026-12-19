import { describe, expect, it } from "vitest";
import { generateSampleData } from "./sample";
import { detectKind } from "./parsers/detect";
import { parseAws } from "./parsers/aws";
import { parseGcp } from "./parsers/gcp";
import { parseAzure } from "./parsers/azure";
import { parseInventory } from "./parsers/inventory";
import { ymd } from "./dates";

const lastDay = new Date(Date.UTC(2026, 10, 30));

describe("generateSampleData", () => {
  const data = generateSampleData({ lastDay });

  it("is deterministic for a fixed last day", () => {
    expect(generateSampleData({ lastDay })).toEqual(data);
  });

  it("writes each export in a format the importer recognises", () => {
    expect(detectKind(data.aws)).toBe("aws");
    expect(detectKind(data.gcp)).toBe("gcp");
    expect(detectKind(data.azure)).toBe("azure");
    expect(detectKind(data.inventory)).toBe("inventory");
  });

  it("parses without skipping any rows", () => {
    for (const parse of [parseAws, parseGcp, parseAzure]) {
      const text = parse === parseAws ? data.aws : parse === parseGcp ? data.gcp : data.azure;
      const r = parse(text);
      expect(r.skipped).toBe(0);
      expect(r.records.length).toBeGreaterThan(0);
    }
    const inv = parseInventory(data.inventory);
    expect(inv.skipped).toBe(0);
    expect(inv.resources.filter((r) => r.resourceType === "vm").length).toBeGreaterThan(0);
    expect(inv.resources.filter((r) => r.resourceType === "disk").length).toBeGreaterThan(0);
  });

  it("covers 90 days ending on the last day by default, or the number of days asked for", () => {
    const days = (text: string) => new Set(parseAws(text).records.map((r) => ymd(r.date)));
    const all = [...days(data.aws)].sort();
    expect(all).toHaveLength(90);
    expect(all.at(-1)).toBe("2026-11-30");
    expect(all[0]).toBe("2026-09-02");
    expect(days(generateSampleData({ lastDay, days: 10 }).aws).size).toBe(10);
    expect(data.lastDay).toEqual(lastDay);
  });

  it("ends yesterday when no last day is given", () => {
    const now = new Date();
    const yesterday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
    expect(generateSampleData({ days: 2 }).lastDay).toEqual(yesterday);
  });

  it("tags most spend with a team and leaves some untagged", () => {
    const teams = new Set(parseAws(data.aws).records.map((r) => r.team));
    expect(teams.size).toBeGreaterThan(1);
    const gcpTeams = new Set(parseGcp(data.gcp).records.map((r) => r.team));
    const azTeams = new Set(parseAzure(data.azure).records.map((r) => r.team));
    expect([...teams, ...gcpTeams, ...azTeams]).toContain("untagged");
  });
});
