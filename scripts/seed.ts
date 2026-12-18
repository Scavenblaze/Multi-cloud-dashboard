import { loadSampleData } from "../lib/demo";
import { runAlertChecks } from "../lib/alerts";

async function main() {
  const t = Date.now();
  const results = await loadSampleData();
  for (const r of results) console.log(`${r.filename}: ${r.rows} rows, ${r.inserted} inserted, ${r.updated} updated`);
  console.log(`loaded in ${Date.now() - t} ms`);
  if (process.argv.includes("--alerts")) console.log(JSON.stringify(await runAlertChecks(), null, 2));
}
main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
