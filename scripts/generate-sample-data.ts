import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateSampleData } from "../lib/sample";

const out = join(process.cwd(), "sample-data");
mkdirSync(out, { recursive: true });
const data = generateSampleData();
const files: [string, string][] = [
  ["aws-cur.csv", data.aws],
  ["gcp-billing-export.csv", data.gcp],
  ["azure-cost-export.csv", data.azure],
  ["resource-inventory.csv", data.inventory],
];
for (const [name, csv] of files) {
  writeFileSync(join(out, name), csv);
  console.log(`wrote sample-data/${name} (${(csv.length / 1024).toFixed(0)} KB, ${csv.split("\n").length - 1} rows)`);
}
console.log(`usage through ${data.lastDay.toISOString().slice(0, 10)}`);
