import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodeUpload, UploadError } from "./upload";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("decodeUpload", () => {
  it("passes plain CSV through and drops a byte-order mark", () => {
    expect(decodeUpload(bytes("\uFEFFa,b\n1,2"), "costs.csv")).toEqual({ text: "a,b\n1,2", filename: "costs.csv" });
  });
  it("unpacks gzip and strips .gz from the name", () => {
    const r = decodeUpload(gzipSync("a,b\n1,2"), "cur-00001.csv.gz");
    expect(r).toEqual({ text: "a,b\n1,2", filename: "cur-00001.csv" });
  });
  it("detects gzip by its header even without a .gz name", () => {
    expect(decodeUpload(gzipSync("x"), "export.csv").text).toBe("x");
  });
  it("rejects a .gz file that isn't gzip", () => {
    expect(() => decodeUpload(bytes("a,b"), "bad.csv.gz")).toThrow(UploadError);
  });
  it("rejects corrupt gzip", () => {
    const broken = gzipSync("a,b\n1,2".repeat(100)).subarray(0, 20);
    expect(() => decodeUpload(broken, "broken.csv.gz")).toThrow(/couldn't be decompressed/);
  });
  it("stops at the unpacked size limit", () => {
    const big = gzipSync("x".repeat(5000));
    expect(() => decodeUpload(big, "big.csv.gz", 1000)).toThrow(/unpacks to more than/);
  });
  it("has no limit when given Infinity", () => {
    expect(decodeUpload(gzipSync("x".repeat(5000)), "big.csv.gz", Infinity).text).toHaveLength(5000);
  });
});
