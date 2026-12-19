import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ingest from "@/lib/ingest";
import { setupTestDb } from "@/test/db.test";
import { cookieJar } from "@/test/next-mocks.test";
import { signInAs } from "@/test/fixtures.test";
import { collections } from "@/lib/mongodb";
import { POST } from "./route";

setupTestDb({ resetEach: true });
beforeEach(() => cookieJar.clear());
afterEach(() => vi.restoreAllMocks());

const CSV = [
  "provider,resource_id,resource_type,size,vcpus,state,attached_to,avg_cpu_pct_14d,max_cpu_pct_14d",
  "aws,i-1,vm,m5.large,2,running,,3,9",
].join("\n");

const upload = (files: [content: string | Uint8Array, name: string][], headers: Record<string, string> = {}) => {
  const body = new FormData();
  for (const [content, name] of files) body.append("file", new File([content as BlobPart], name));
  return POST(new Request("http://localhost/api/import", { method: "POST", body, headers: { host: "localhost", ...headers } }));
};

describe("POST /api/import", () => {
  it("refuses cross-site requests before anything else", async () => {
    await signInAs("admin");
    const res = await upload([[CSV, "inv.csv"]], { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Cross-site requests aren't allowed." });
    const bad = await upload([[CSV, "inv.csv"]], { origin: "not a url" });
    expect(bad.status).toBe(403);
  });

  it("allows same-origin requests, including behind a proxy", async () => {
    await signInAs("admin");
    expect((await upload([[CSV, "inv.csv"]], { origin: "http://localhost" })).status).toBe(200);
    expect((await upload([[CSV, "inv.csv"]], { origin: "https://dash.example.com", "x-forwarded-host": "dash.example.com" })).status).toBe(200);
  });

  it("needs a database", async () => {
    const saved = process.env.MONGODB_URI;
    delete process.env.MONGODB_URI;
    try {
      expect((await upload([[CSV, "inv.csv"]])).status).toBe(503);
    } finally {
      process.env.MONGODB_URI = saved;
    }
  });

  it("is admin-only", async () => {
    const out = await upload([[CSV, "inv.csv"]]);
    expect(out.status).toBe(401);
    await signInAs("user");
    const user = await upload([[CSV, "inv.csv"]]);
    expect(user.status).toBe(403);
    expect(await user.json()).toEqual({ error: "Only admins can import data." });
    expect(await (await collections()).resources.countDocuments()).toBe(0);
  });

  it("needs multipart form data with a file", async () => {
    await signInAs("admin");
    const notForm = await POST(new Request("http://localhost/api/import", { method: "POST", body: "x", headers: { "content-type": "text/plain" } }));
    expect(notForm.status).toBe(400);
    const empty = await POST(new Request("http://localhost/api/import", { method: "POST", body: new FormData() }));
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: "No file uploaded." });
  });

  it("imports a CSV", async () => {
    await signInAs("admin");
    const res = await upload([[CSV, "inv.csv"]]);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ kind: "inventory", filename: "inv.csv", inserted: 1 });
  });

  it("imports a gzipped CSV under its unzipped name", async () => {
    await signInAs("admin");
    const res = await upload([[gzipSync(CSV), "inv.csv.gz"]]);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ kind: "inventory", filename: "inv.csv", inserted: 1 });
  });

  it("returns one result per file when several are sent", async () => {
    await signInAs("admin");
    const res = await upload([[CSV, "a.csv"], [gzipSync(CSV), "b.csv.gz"]]);
    const json = (await res.json()) as { results: { filename: string }[] };
    expect(json.results.map((r) => r.filename)).toEqual(["a.csv", "b.csv"]);
  });

  it("explains files it can't read", async () => {
    await signInAs("admin");
    const fake = await upload([["not gzip", "x.csv.gz"]]);
    expect(fake.status).toBe(422);
    expect(await fake.json()).toEqual({ error: "x.csv.gz isn't a valid gzip file." });
    const unknown = await upload([["a,b\n1,2", "mystery.csv"]]);
    expect(unknown.status).toBe(422);
    expect((await unknown.json()).error).toMatch(/could not recognise/);
  });

  it("hides unexpected errors", async () => {
    await signInAs("admin");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(ingest, "importCsv").mockRejectedValue(new Error("E11000 internal detail"));
    const res = await upload([[CSV, "inv.csv"]]);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Import failed. See the function logs." });
  });
});
