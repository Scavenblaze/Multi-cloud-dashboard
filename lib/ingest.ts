import { randomUUID } from "node:crypto";
import type { AnyBulkWriteOperation } from "mongodb";
import { collections } from "./mongodb";
import { rollupDaily, type ParseResult } from "./parsers/common";
import { parseAws } from "./parsers/aws";
import { parseGcp } from "./parsers/gcp";
import { parseAzure } from "./parsers/azure";
import { parseInventory } from "./parsers/inventory";
import { detectKind, type ExportKind } from "./parsers/detect";
import type { CostRecord, ImportDoc, ResourceDoc } from "./types";
import { CURRENCY, inrRate } from "./currency";
import { getSettings } from "./settings";

const PARSERS: Record<"aws" | "gcp" | "azure", (t: string) => ParseResult> = {
  aws: parseAws,
  gcp: parseGcp,
  azure: parseAzure,
};

export class ImportError extends Error {}

/**
 * Import one CSV end to end: detect the format, parse it, roll up to one record per resource-day,
 * convert each currency to INR (rejecting any with no known rate), and bulk-upsert by deterministic
 * `_id` so re-importing the same file replaces rather than duplicates. Returns an {@link ImportDoc}
 * summary. Throws {@link ImportError} on an unrecognised format or a missing exchange rate.
 */
export async function importCsv(text: string, filename: string, forcedKind?: ExportKind): Promise<ImportDoc> {
  const kind = forcedKind ?? detectKind(text);
  if (!kind) {
    throw new ImportError(
      `${filename}: could not recognise the export format from its header row. Expected an AWS CUR, GCP billing export, Azure cost export, or resource inventory CSV.`,
    );
  }
  const importId = randomUUID();
  const importedAt = new Date();
  const c = await collections();

  if (kind === "inventory") {
    const { resources, warnings, skipped } = parseInventory(text);
    const ops: AnyBulkWriteOperation<ResourceDoc>[] = resources.map((r) => ({
      replaceOne: { filter: { _id: r._id }, replacement: { ...r, importId, importedAt }, upsert: true },
    }));
    const res = ops.length ? await c.resources.bulkWrite(ops, { ordered: false }) : null;
    const doc: ImportDoc = {
      _id: importId,
      kind,
      filename,
      rows: resources.length + skipped,
      inserted: res?.upsertedCount ?? 0,
      updated: res?.modifiedCount ?? 0,
      skipped,
      warnings,
      minDate: null,
      maxDate: null,
      createdAt: importedAt,
    };
    await c.imports.insertOne(doc);
    return doc;
  }

  const parsed = PARSERS[kind](text);
  const daily = rollupDaily(parsed.records);
  const warnings = [...parsed.warnings];
  const { usdInrRate } = await getSettings();
  const converted = new Map<string, number>();
  const missing = new Set<string>();
  for (const r of daily) {
    const rate = inrRate(r.currency, usdInrRate);
    if (rate == null) {
      missing.add(r.currency);
      continue;
    }
    if (r.currency !== CURRENCY) {
      converted.set(r.currency, rate);
      r.sourceCurrency = r.currency;
      r.fxRate = rate;
      r.cost = Math.round(r.cost * rate * 1e4) / 1e4;
      r.listCost = Math.round(r.listCost * rate * 1e4) / 1e4;
      r.currency = CURRENCY;
    }
  }
  if (missing.size) {
    const codes = [...missing];
    throw new ImportError(`${filename}: no exchange rate for ${codes.join(", ")}. Set ${codes.map((c) => `${c}_INR_RATE`).join(", ")} to import it.`);
  }
  for (const [cur, rate] of converted) warnings.push(`Converted ${cur} to rupees at ₹${rate} per ${cur}.`);
  if (parsed.records.length && daily.length < parsed.records.length) {
    warnings.push(`${parsed.records.length} line items rolled up to ${daily.length} daily records.`);
  }

  let inserted = 0;
  let updated = 0;
  const CHUNK = 1000;
  for (let i = 0; i < daily.length; i += CHUNK) {
    const ops: AnyBulkWriteOperation<CostRecord>[] = daily.slice(i, i + CHUNK).map((r) => ({
      replaceOne: { filter: { _id: r._id }, replacement: { ...r, importId, importedAt }, upsert: true },
    }));
    const res = await c.costs.bulkWrite(ops, { ordered: false });
    inserted += res.upsertedCount;
    updated += res.modifiedCount;
  }

  let min = Infinity;
  let max = -Infinity;
  for (const r of daily) {
    const t = r.date.getTime();
    if (t < min) min = t;
    if (t > max) max = t;
  }
  const doc: ImportDoc = {
    _id: importId,
    kind,
    filename,
    rows: parsed.records.length + parsed.skipped,
    inserted,
    updated,
    skipped: parsed.skipped,
    warnings,
    minDate: daily.length ? new Date(min) : null,
    maxDate: daily.length ? new Date(max) : null,
    createdAt: importedAt,
  };
  await c.imports.insertOne(doc);
  return doc;
}
