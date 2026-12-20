import { describe, expect, it } from "vitest";
import {
  categorize,
  envFromTags,
  getter,
  num,
  parseCsv,
  type ParsedRecord,
  parseTagBlob,
  rollupDaily,
  sha1,
  teamFromTags,
  utcDay,
} from "./common";

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

describe("num", () => {
  it("strips currency symbols, commas and whitespace", () => {
    expect(num("$1,234.50")).toBe(1234.5);
    expect(num("1,000")).toBe(1000);
    expect(num(" 10 ")).toBe(10);
  });
  it("returns 0 for empty, missing or non-numeric input", () => {
    expect(num("")).toBe(0);
    expect(num(undefined)).toBe(0);
    expect(num("abc")).toBe(0);
  });
});

describe("utcDay", () => {
  it("parses US M/D/YYYY dates as a UTC calendar day", () => {
    expect(ymd(utcDay("1/5/2025"))).toBe("2025-01-05");
  });
  it("parses ISO dates without shifting the day", () => {
    expect(ymd(utcDay("2025-03-15"))).toBe("2025-03-15");
  });
  it("normalises offset-aware timestamps to their UTC day", () => {
    expect(ymd(utcDay("2025-03-15T10:00:00+05:30"))).toBe("2025-03-15");
  });
  it("returns null for empty or invalid input", () => {
    expect(utcDay("")).toBeNull();
    expect(utcDay("not-a-date")).toBeNull();
  });
});

describe("parseTagBlob", () => {
  it("parses a JSON object", () => {
    expect(parseTagBlob('{"team":"data","env":"prod"}')).toEqual({ team: "data", env: "prod" });
  });
  it("parses a GCP [{key,value}] array", () => {
    expect(parseTagBlob('[{"key":"team","value":"ml"}]')).toEqual({ team: "ml" });
  });
  it("parses Azure brace-less \"k\": \"v\" blobs", () => {
    expect(parseTagBlob('"team": "web","env": "dev"')).toEqual({ team: "web", env: "dev" });
  });
  it("returns an empty object for empty input", () => {
    expect(parseTagBlob("")).toEqual({});
  });
  it("skips array entries without a key and turns values into text", () => {
    expect(parseTagBlob('[{"key":"team","value":"ml"},{"value":"orphan"},null,{"key":"tier"},{"key":"n","value":3}]')).toEqual({ team: "ml", tier: "", n: "3" });
    expect(parseTagBlob('{"cpu":4,"spot":true}')).toEqual({ cpu: "4", spot: "true" });
  });
});

describe("parseCsv", () => {
  it("trims headers and drops blank lines", () => {
    expect(parseCsv(" a , b \n1,2\n\n  \n3,4\n")).toEqual({ headers: ["a", "b"], rows: [{ a: "1", b: "2" }, { a: "3", b: "4" }] });
  });
  it("handles an empty file", () => {
    expect(parseCsv("")).toEqual({ headers: [], rows: [] });
  });
});

describe("teamFromTags / envFromTags", () => {
  it("reads the team tag case-insensitively and lowercases it", () => {
    expect(teamFromTags({ Team: "Data" })).toBe("data");
    expect(teamFromTags({ owner_team: "Platform" })).toBe("platform");
  });
  it("prefers team over cost-center keys", () => {
    expect(teamFromTags({ costcenter: "cc", team: "web" })).toBe("web");
  });
  it("falls back to untagged", () => {
    expect(teamFromTags({})).toBe("untagged");
  });
  it("reads env/environment/stage", () => {
    expect(envFromTags({ Environment: "Prod" })).toBe("prod");
    expect(envFromTags({ stage: "QA" })).toBe("qa");
    expect(envFromTags({})).toBeNull();
  });
});

describe("categorize", () => {
  it("maps keywords to a category", () => {
    expect(categorize("EKS cluster")).toBe("containers");
    expect(categorize("Lambda function")).toBe("serverless");
    expect(categorize("S3 bucket")).toBe("storage");
    expect(categorize("BigQuery")).toBe("analytics");
    expect(categorize("EC2 instance")).toBe("compute");
  });
  it("falls back to other", () => {
    expect(categorize("totally unknown thing")).toBe("other");
  });
});

describe("getter", () => {
  const get = getter(["lineItem/UnblendedCost", "Foo Bar"]);
  const row = { "lineItem/UnblendedCost": " 5 ", "Foo Bar": "" };
  it("matches headers case-insensitively and trims the value", () => {
    expect(get(row, "lineitem/unblendedcost")).toBe("5");
  });
  it("tries aliases in order and skips empty values", () => {
    expect(get(row, "nope", "lineItem/UnblendedCost")).toBe("5");
    expect(get(row, "missing", "Foo Bar")).toBe("");
  });
});

describe("sha1", () => {
  it("is deterministic and sensitive to input, tolerating nullish parts", () => {
    expect(sha1("a", "b")).toBe(sha1("a", "b"));
    expect(sha1("a", "b")).not.toBe(sha1("a", "c"));
    expect(sha1("a", null, undefined)).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe("rollupDaily", () => {
  const rec = (over: Partial<ParsedRecord> = {}): ParsedRecord => ({
    provider: "aws",
    date: new Date(Date.UTC(2025, 0, 5)),
    accountId: "111",
    accountName: null,
    service: "EC2",
    serviceRaw: "EC2",
    category: "compute",
    sku: "BoxUsage",
    resourceId: "i-1",
    region: "us-east-1",
    team: "data",
    env: null,
    tags: {},
    usageAmount: 1,
    usageUnit: "Hrs",
    listCost: 0,
    cost: 0,
    currency: "USD",
    ...over,
  });

  it("sums usage and cost for rows that share a daily grain", () => {
    const out = rollupDaily([
      rec({ usageAmount: 2, listCost: 10, cost: 10 }),
      rec({ usageAmount: 3, listCost: 20, cost: 20 }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].usageAmount).toBe(5);
    expect(out[0].cost).toBe(30);
    expect(out[0].listCost).toBe(30);
    expect(out[0]._id).toMatch(/^[0-9a-f]{40}$/);
  });

  it("keeps rows with a different grain separate", () => {
    const out = rollupDaily([rec({ region: "us-east-1" }), rec({ region: "eu-west-1" })]);
    expect(out).toHaveLength(2);
  });

  it("rounds cost to 6 decimal places", () => {
    const out = rollupDaily([rec({ cost: 0.1 }), rec({ cost: 0.2 })]);
    expect(out[0].cost).toBe(0.3);
  });
});

describe("parseTagBlob fallback", () => {
  it("reads key=value and key:value pairs separated by ; or ,", () => {
    expect(parseTagBlob("team=web; env:prod,owner = ana")).toEqual({ team: "web", env: "prod", owner: "ana" });
    expect(parseTagBlob("loose words")).toEqual({});
  });
});
