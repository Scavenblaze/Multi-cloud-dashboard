// Imports exports of any size directly, bypassing the 4.5 MB upload limit: npm run import -- file.csv [file.csv.gz ...]
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { importCsv } from "../lib/ingest";
import { decodeUpload } from "../lib/upload";

async function main() {
  const files = process.argv.slice(2);
  if (!files.length) throw new Error("Usage: tsx scripts/import.ts <file.csv | file.csv.gz> [...]");
  for (const f of files) {
    const { text, filename } = decodeUpload(readFileSync(f), basename(f), Infinity);
    const r = await importCsv(text, filename);
    console.log(`${f}: ${r.kind}, ${r.rows} rows, ${r.inserted} new, ${r.updated} updated${r.warnings.length ? `\n  ${r.warnings.join("\n  ")}` : ""}`);
  }
}
main().then(() => process.exit(0), (e) => { console.error(e.message ?? e); process.exit(1); });
