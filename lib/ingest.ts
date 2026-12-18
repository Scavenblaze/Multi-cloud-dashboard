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

const PARSERS: Record<"aws" | "gcp" | "azure", (t: string) => ParseResult> = {
  aws: parseAws,
  gcp: parseGcp,
  azure: parseAzure,
};

export class ImportError extends Error {}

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
  const currencies = new Set(daily.map((r) => r.currency));
  if ([...currencies].some((cur) => cur !== "USD")) {
    warnings.push(`Non-USD currency found (${[...currencies].join(", ")}). Costs are stored as-is without FX conversion.`);
  }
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
