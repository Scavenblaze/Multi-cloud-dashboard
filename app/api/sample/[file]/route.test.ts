import { describe, expect, it } from "vitest";
import { detectKind } from "@/lib/parsers/detect";
import { GET } from "./route";

const get = (file: string) => GET(new Request(`http://localhost/api/sample/${file}`), { params: Promise.resolve({ file }) });

describe("GET /api/sample/[file]", () => {
  it.each([
    ["aws", "aws-cur.csv"],
    ["gcp", "gcp-billing-export.csv"],
    ["azure", "azure-cost-export.csv"],
    ["inventory", "resource-inventory.csv"],
  ])("downloads the %s sample", async (file, filename) => {
    const res = await get(file);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="${filename}"`);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(detectKind(await res.text())).toBe(file);
  });

  it.each(["oracle", "constructor", "toString", "__proto__", "hasOwnProperty"])("404s for %s", async (file) => {
    const res = await get(file);
    expect(res.status).toBe(404);
  });
});
