import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as ingest from "@/lib/ingest";
import * as alerts from "@/lib/alerts";
import { sessionFor, setupApi } from "@/test/api.test";
import { collections } from "@/lib/mongodb";
import { detectKind } from "@/lib/parsers/detect";

const { api } = setupApi();
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const CSV = [
  "provider,resource_id,resource_type,size,vcpus,state,attached_to,avg_cpu_pct_14d,max_cpu_pct_14d",
  "aws,i-1,vm,m5.large,2,running,,3,9",
].join("\n");

const upload = (cookie: string, files: [content: string | Buffer, name: string][]) => {
  const req = api().post("/api/import").set("Cookie", cookie);
  for (const [content, name] of files) req.attach("file", Buffer.from(content), name);
  return req;
};

describe("POST /api/import", () => {
  it("needs a database", async () => {
    const saved = process.env.MONGODB_URI;
    delete process.env.MONGODB_URI;
    try {
      const res = await upload("", [[CSV, "inv.csv"]]);
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: "MONGODB_URI is not configured." });
    } finally {
      process.env.MONGODB_URI = saved;
    }
  });

  it("is admin-only", async () => {
    const out = await upload("", [[CSV, "inv.csv"]]);
    expect(out.status).toBe(401);
    const { cookie } = await sessionFor("user");
    const user = await upload(cookie, [[CSV, "inv.csv"]]);
    expect(user.status).toBe(403);
    expect(user.body).toEqual({ error: "Only admins can import data." });
    expect(await (await collections()).resources.countDocuments()).toBe(0);
  });

  it("refuses cross-site uploads", async () => {
    const { cookie } = await sessionFor("admin");
    const res = await upload(cookie, [[CSV, "inv.csv"]]).set("Origin", "https://evil.example");
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "Cross-site requests aren't allowed." });
  });

  it("needs multipart form data with a file", async () => {
    const { cookie } = await sessionFor("admin");
    const notForm = await api().post("/api/import").set("Cookie", cookie).set("Content-Type", "text/plain").send("x");
    expect(notForm.status).toBe(400);
    expect(notForm.body).toEqual({ error: "Expected multipart/form-data with a `file` field." });
    const empty = await api().post("/api/import").set("Cookie", cookie).field("note", "no file here");
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ error: "No file uploaded." });
    const otherField = await api().post("/api/import").set("Cookie", cookie).attach("upload", Buffer.from(CSV), "inv.csv");
    expect(otherField.body).toEqual({ error: "No file uploaded." });
    const broken = await api()
      .post("/api/import")
      .set("Cookie", cookie)
      .set("Content-Type", "multipart/form-data; boundary=xyz")
      .send('--xyz\r\nContent-Disposition: form-data; name="file"; filename="a.csv"\r\n\r\nno closing boundary');
    expect(broken.status).toBe(400);
    expect(broken.body).toEqual({ error: "Expected multipart/form-data with a `file` field." });
  });

  it("imports a CSV", async () => {
    const { cookie } = await sessionFor("admin");
    const res = await upload(cookie, [[CSV, "inv.csv"]]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: "inventory", filename: "inv.csv", inserted: 1 });
  });

  it("keeps non-ASCII file names intact", async () => {
    const { cookie } = await sessionFor("admin");
    const res = await upload(cookie, [[CSV, "inventaire-décembre.csv"]]);
    expect(res.body).toMatchObject({ filename: "inventaire-décembre.csv" });
  });

  it("imports a gzipped CSV under its unzipped name", async () => {
    const { cookie } = await sessionFor("admin");
    const res = await upload(cookie, [[gzipSync(CSV), "inv.csv.gz"]]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: "inventory", filename: "inv.csv", inserted: 1 });
  });

  it("returns one result per file when several are sent", async () => {
    const { cookie } = await sessionFor("admin");
    const res = await upload(cookie, [[CSV, "a.csv"], [gzipSync(CSV), "b.csv.gz"]]);
    expect((res.body as { results: { filename: string }[] }).results.map((r) => r.filename)).toEqual(["a.csv", "b.csv"]);
  });

  it("refuses files over 4.5 MB", async () => {
    const { cookie } = await sessionFor("admin");
    const res = await upload(cookie, [[Buffer.alloc(4.5 * 1024 * 1024 + 1, "a"), "huge.csv"]]);
    expect(res.status).toBe(413);
    expect(res.body.error).toMatch(/^Each file can be at most 4\.5 MB/);
  });

  it("explains files it can't read", async () => {
    const { cookie } = await sessionFor("admin");
    const fake = await upload(cookie, [["not gzip", "x.csv.gz"]]);
    expect(fake.status).toBe(422);
    expect(fake.body).toEqual({ error: "x.csv.gz isn't a valid gzip file." });
    const unknown = await upload(cookie, [["a,b\n1,2", "mystery.csv"]]);
    expect(unknown.status).toBe(422);
    expect(unknown.body.error).toMatch(/could not recognise/);
  });

  it("hides unexpected errors", async () => {
    const { cookie } = await sessionFor("admin");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(ingest, "importCsv").mockRejectedValue(new Error("E11000 internal detail"));
    const res = await upload(cookie, [[CSV, "inv.csv"]]);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Import failed. See the function logs." });
  });
});

describe("GET /api/sample/:file", () => {
  it.each([
    ["aws", "aws-cur.csv"],
    ["gcp", "gcp-billing-export.csv"],
    ["azure", "azure-cost-export.csv"],
    ["inventory", "resource-inventory.csv"],
  ])("downloads the %s sample", async (file, filename) => {
    const res = await api().get(`/api/sample/${file}`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe(`attachment; filename="${filename}"`);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(detectKind(res.text)).toBe(file);
  });

  it.each(["oracle", "constructor", "toString", "__proto__", "hasOwnProperty"])("404s for %s", async (file) => {
    const res = await api().get(`/api/sample/${file}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Not found." });
  });
});

describe("GET /api/cron/daily", () => {
  const call = (authorization?: string) => (authorization ? api().get("/api/cron/daily").set("Authorization", authorization) : api().get("/api/cron/daily"));
  const EMPTY_RUN = { checkedThrough: null, spikesFound: 0, newAlerts: 0, emails: [] };

  it("runs without a secret only off Vercel", async () => {
    const local = await call();
    expect(local.status).toBe(200);
    expect(local.body).toEqual(EMPTY_RUN);
    vi.stubEnv("VERCEL", "1");
    expect((await call()).status).toBe(401);
  });

  it("requires the exact bearer secret when CRON_SECRET is set", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    for (const header of [undefined, "Bearer wrong!", "Bearer s3cre", "s3cret", "bearer s3cret"]) {
      const res = await call(header);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "Unauthorized" });
    }
    const ok = await call("Bearer s3cret");
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual(EMPTY_RUN);
  });

  it("asks for the daily update", async () => {
    const spy = vi.spyOn(alerts, "runAlertChecks");
    vi.spyOn(console, "info").mockImplementation(() => {});
    await call();
    expect(spy).toHaveBeenCalledWith({ daily: true });
  });

  it("hides internal errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(alerts, "runAlertChecks").mockRejectedValue(new Error("mongodb://user:password@host refused"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Alert checks failed. See the function logs." });
  });
});
